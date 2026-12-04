using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

public static class ArcadeServer {
    public class Account {
        public string name { get; set; }
        public string salt { get; set; }
        public string hash { get; set; }
    }
    public class Attempt {
        public string ticket { get; set; }
        public string name { get; set; }
        public string game { get; set; }
        public long start { get; set; }
        public string outcome { get; set; }
        public int? value { get; set; }
        public long finished { get; set; }
        public int[] deck { get; set; }
        public int puzzleId { get; set; }
    }
    public class Puzzle {
        public object question { get; set; }
        public string answer { get; set; }
    }
    public class Database {
        public List<Account> accounts { get; set; }
        public List<Attempt> attempts { get; set; }
        public Database() { accounts = new List<Account>(); attempts = new List<Attempt>(); }
    }
    public class Rank {
        public string name { get; set; }
        public int value { get; set; }
        public int rank { get; set; }
    }
    class Login {
        public string Name;
        public long Expiry;
    }
    class ClientError : Exception {
        public readonly int Code;
        public ClientError(int code, string message) : base(message) { Code = code; }
    }
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue };
    static readonly RNGCryptoServiceProvider RandomBytes = new RNGCryptoServiceProvider();
    static readonly Dictionary<string, Login> Sessions = new Dictionary<string, Login>();
    static readonly string[] Games = { "slide", "blocks", "sudoku", "color", "nono", "sky", "memory" };
    static readonly Dictionary<string, string> Answers = new Dictionary<string, string> {
        {"slide", "123456780"}, {"sudoku", "1234341221434321"}, {"sky", "2143341242311324"},
        {"color", "0121012221222220222000200"}, {"nono", "0111011011111110111000100"}
    };
    static readonly Dictionary<string, string> Types = new Dictionary<string, string> {
        {"/", "text/html"}, {"/index.html", "text/html"}, {"/style.css", "text/css"}, {"/app.js", "application/javascript"}
    };
    static Database db;
    static Dictionary<string, Puzzle[]> puzzles;
    static readonly Random PuzzleRandom = new Random();
    static string directory, dataFile;
    static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970,1,1)).TotalMilliseconds; }
    static int Limit(string game) { return game == "blocks" ? 90000 : 300000; }

    public static void Run(string path, int port, bool lan) {
        directory = path;
        puzzles = Json.Deserialize<Dictionary<string, Puzzle[]>>(File.ReadAllText(Path.Combine(path, "lib", "puzzle-catalog.json")));
        string dataDirectory = Path.Combine(path, "arcade-data");
        Directory.CreateDirectory(dataDirectory);
        dataFile = Path.Combine(dataDirectory, "records.json");
        using (var dataLock = new FileStream(Path.Combine(dataDirectory, "server.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
        using (var listener = new HttpListener()) {
            db = File.Exists(dataFile) ? Json.Deserialize<Database>(File.ReadAllText(dataFile)) : new Database();
            listener.Prefixes.Add("http://" + (lan ? "+" : "localhost") + ":" + port + "/");
            if (!lan) listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
            listener.Start();
            Console.WriteLine("Arcade: http://localhost:" + port + "/");
            if (lan) Console.WriteLine("Classroom devices: http://<host IPv4>:" + port + "/");
            while (listener.IsListening) {
                HttpListenerContext ctx = listener.GetContext();
                try { Dispatch(ctx); }
                catch (ClientError error) { Reply(ctx, error.Code, new { error = error.Message }); }
                catch (Exception error) {
                    Console.Error.WriteLine(error.GetType().Name + ": " + error.Message);
                    Reply(ctx, 500, new { error = "오락실에 오류가 생겼어. 잠시 뒤 다시 시도해 줘." });
                }
                finally { ctx.Response.Close(); }
            }
        }
    }

    static void Save() {
        string staged = dataFile + ".tmp";
        try {
            File.WriteAllText(staged, Json.Serialize(db), new UTF8Encoding(false));
            if (File.Exists(dataFile)) File.Replace(staged, dataFile, null);
            else File.Move(staged, dataFile);
        } catch {
            db = File.Exists(dataFile) ? Json.Deserialize<Database>(File.ReadAllText(dataFile)) : new Database();
            throw;
        }
    }
    static void Send(HttpListenerContext ctx, int status, string type, byte[] data) {
        try {
            ctx.Response.StatusCode = status;
            ctx.Response.ContentType = type + "; charset=utf-8";
            ctx.Response.Headers["Cache-Control"] = "no-store";
            ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
            ctx.Response.ContentLength64 = data.Length;
            ctx.Response.OutputStream.Write(data, 0, data.Length);
        } catch (HttpListenerException) { }
        catch (IOException) { }
    }
    static void Reply(HttpListenerContext ctx, int status, object data) {
        Send(ctx, status, "application/json", Encoding.UTF8.GetBytes(Json.Serialize(data)));
    }
    static void Require(bool condition, int code, string message) {
        if (!condition) throw new ClientError(code, message);
    }
    static Dictionary<string, object> Body(HttpListenerRequest req) {
        Require(req.ContentLength64 >= 0 && req.ContentLength64 <= 65536, 413, "요청이 너무 커.");
        Require((req.ContentType ?? "").Split(';')[0] == "application/json", 400, "요청 형식이 올바르지 않아.");
        try {
            using (var reader = new StreamReader(req.InputStream, Encoding.UTF8))
                return Json.Deserialize<Dictionary<string, object>>(reader.ReadToEnd()) ?? new Dictionary<string, object>();
        } catch (ArgumentException) { throw new ClientError(400, "요청 형식이 올바르지 않아."); }
    }
    static string Field(Dictionary<string, object> data, string key) {
        object value;
        return data.TryGetValue(key, out value) ? value as string ?? "" : "";
    }
    static object[] Items(Dictionary<string, object> data, string key) {
        object value;
        if (data.TryGetValue(key, out value)) {
            var array = value as System.Collections.IList;
            if (array != null) return array.Cast<object>().ToArray();
        }
        return new object[0];
    }
    static byte[] Bytes(int length) {
        byte[] result = new byte[length];
        RandomBytes.GetBytes(result);
        return result;
    }
    static string Token() { return BitConverter.ToString(Bytes(24)).Replace("-", "").ToLowerInvariant(); }
    static byte[] Hash(string password, byte[] salt) {
        using (var kdf = new Rfc2898DeriveBytes(password, salt, 180000)) return kdf.GetBytes(32);
    }
    static bool Equal(byte[] first, byte[] second) {
        if (first.Length != second.Length) return false;
        int difference = 0;
        for (int i = 0; i < first.Length; i++) difference |= first[i] ^ second[i];
        return difference == 0;
    }
    static void SetCookie(HttpListenerContext ctx, string token, int age) {
        ctx.Response.Headers.Add("Set-Cookie", "arcade=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + age + (ctx.Request.IsSecureConnection ? "; Secure" : ""));
    }
    static string User(HttpListenerRequest req) {
        var cookie = req.Cookies["arcade"];
        Login login;
        return cookie != null && Sessions.TryGetValue(cookie.Value, out login) && login.Expiry > Now() ? login.Name : null;
    }
    static void Auth(HttpListenerContext ctx, Dictionary<string, object> data, bool register) {
        string name = Field(data,"name").Trim().Normalize(NormalizationForm.FormKC);
        string password = Field(data,"password");
        Require(name.Length > 0 && name.Length <= 20 && !name.Any(Char.IsControl) && password.Length > 0 && password.Length <= 128,400,"이름과 비밀번호를 입력해 줘.");
        var account = db.accounts.FirstOrDefault(a => String.Equals(a.name,name,StringComparison.OrdinalIgnoreCase));
        if (register) {
            Require(password == Field(data,"passwordConfirmation"),400,"두 비밀번호가 서로 달라. 새 비밀번호를 두 칸에 다시 입력해 줘.");
            Require(account == null,409,"이미 쓰고 있는 이름이야. 구분할 수 있는 별명을 적어 줘.");
            byte[] salt = Bytes(16);
            account = new Account {name=name,salt=Convert.ToBase64String(salt),hash=Convert.ToBase64String(Hash(password,salt))};
            db.accounts.Add(account);
            Save();
        } else {
            byte[] derived = Hash(password,account == null ? new byte[16] : Convert.FromBase64String(account.salt));
            Require(account != null && Equal(derived,Convert.FromBase64String(account.hash)),401,"이름이나 비밀번호를 확인해 줘.");
        }
        string token = Token();
        foreach (string key in Sessions.Where(pair => pair.Value.Expiry <= Now()).Select(pair => pair.Key).ToArray()) Sessions.Remove(key);
        Sessions[token] = new Login {Name=account.name,Expiry=Now()+43200000};
        SetCookie(ctx,token,43200);
        Reply(ctx,200,new {name=account.name});
    }

    static void Dispatch(HttpListenerContext ctx) {
        var req = ctx.Request;
        string path = req.Url.AbsolutePath;
        string type;
        if (req.HttpMethod == "GET" && Types.TryGetValue(path,out type)) {
            Send(ctx,200,type,File.ReadAllBytes(Path.Combine(directory,path == "/" ? "index.html" : path.Substring(1))));
            return;
        }
        string user = User(req);
        if (req.HttpMethod == "GET" && path == "/api/me") { Reply(ctx,200,new {name=user}); return; }
        if (req.HttpMethod == "GET" && path == "/api/ranks") {
            Require(user != null,401,"로그인하면 우리 반 순위표를 볼 수 있어.");
            Reply(ctx,200,Rankings(user));
            return;
        }
        Require(req.HttpMethod == "POST" && path.StartsWith("/api/"),404,"페이지를 찾을 수 없어.");
        var data = Body(req);
        if (path == "/api/register" || path == "/api/login") { Auth(ctx,data,path.EndsWith("register")); return; }
        Require(user != null,401,"먼저 로그인해 줘.");
        if (path == "/api/logout") {
            Sessions.Remove(req.Cookies["arcade"].Value);
            SetCookie(ctx,"",0);
            Reply(ctx,200,new {ok=true});
        } else if (path == "/api/start") {
            Start(ctx,user,Field(data,"game"));
        } else if (path == "/api/finish" || path == "/api/abandon") {
            var attempt = db.attempts.LastOrDefault(a => a.name == user && a.ticket == Field(data,"ticket"));
            Require(attempt != null,404,"도전 기록을 찾을 수 없어.");
            if (attempt.outcome == "started") {
                if (path.EndsWith("abandon")) {
                    attempt.outcome = "abandoned";
                } else {
                    Complete(attempt,data);
                }
                Save();
            }
            Reply(ctx,200,new {value=attempt.value,outcome=attempt.outcome});
        } else throw new ClientError(404,"페이지를 찾을 수 없어.");
    }

    static void Start(HttpListenerContext ctx, string user, string game) {
        Require(Games.Contains(game),400,"게임을 다시 골라 줘.");
        long now = Now();
        var history = db.attempts.Where(a => a.name == user).Reverse().ToList();
        var latest = history.FirstOrDefault();
        bool active = latest != null && latest.outcome == "started" && now-latest.start < Limit(latest.game)+8000;
        Require(!active,409,"이미 진행 중인 도전이 있어. 기존 판을 닫거나 제한 시간이 끝날 때까지 기다려 줘.");
        var streak = history.TakeWhile(a => a.game == game).Reverse().ToList();
        if (streak.Count >= 2 && streak.Count % 2 == 0) {
            long windowStart = streak[streak.Count - 2].start;
            long remaining = 600000 - (now-windowStart);
            if (remaining > 0) {
                long seconds = (remaining+999)/1000;
                throw new ClientError(429,"같은 게임은 " + seconds/60 + "분 " + seconds%60 + "초 뒤에 다시 도전할 수 있어. 다른 게임도 골라 봐!");
            }
        }
        if (latest != null && latest.outcome == "started") latest.outcome = "timeout";
        var attempt = new Attempt {name=user,game=game,start=now,ticket=Token(),outcome="started",deck=game == "memory" ? Deck() : null};
        Puzzle[] pool;
        object question = null;
        if (puzzles.TryGetValue(game, out pool)) {
            var recent = history.Where(a => a.game == game).Take(pool.Length - 1).Select(a => a.puzzleId);
            var choices = Enumerable.Range(1, pool.Length).Except(recent).ToArray();
            attempt.puzzleId = choices[PuzzleRandom.Next(choices.Length)];
            question = pool[attempt.puzzleId - 1].question;
        }
        db.attempts.Add(attempt);
        Save();
        Reply(ctx,200,new {ticket=attempt.ticket,deck=attempt.deck,puzzle=question});
    }
    static int[] Deck() {
        var deck = Enumerable.Range(0,6).Concat(Enumerable.Range(0,6)).ToArray();
        for (int i = deck.Length-1; i > 0; i--) {
            int j = Bytes(1)[0] % (i+1);
            int value = deck[j];
            deck[j] = deck[i];
            deck[i] = value;
        }
        return deck;
    }
    static void Complete(Attempt a, Dictionary<string, object> data) {
        long elapsed = Math.Max(1,Now()-a.start);
        string outcome = Field(data,"outcome");
        int limit = Limit(a.game);
        if (elapsed > limit+8000 || (outcome == "timeout" && a.game != "blocks" && elapsed >= limit)) {
            a.outcome = "timeout";
            return;
        }
        if (a.game == "blocks") {
            Require(outcome == "score",400,"블록 도전을 끝낸 뒤 다시 시도해 줘.");
            a.value = BlockScore(Items(data,"actions"),elapsed);
        } else {
            Require(outcome == "solved",400,"게임을 끝낸 뒤 다시 시도해 줘.");
            bool solved = a.game == "memory" ? ValidMatches(a.deck,Items(data,"actions")) : ValidBoard(a,Items(data,"board"));
            Require(solved,400,"완성된 게임 결과를 확인할 수 없어.");
            a.value = (int)Math.Min(elapsed,limit);
        }
        a.finished = Now();
        a.outcome = "finished";
    }
    static bool ValidBoard(Attempt attempt, object[] board) {
        string game = attempt.game;
        string answer = attempt.puzzleId == 0 ? Answers[game] : puzzles[game][attempt.puzzleId - 1].answer;
        if (board.Length != answer.Length) return false;
        for (int i = 0; i < board.Length; i++) {
            if (!(board[i] is int)) return false;
            int value = (int)board[i];
            if ((game == "nono" || game == "color") && value == -1) value = 0;
            if (value != answer[i]-'0') return false;
        }
        return true;
    }
    static bool ValidMatches(int[] deck, object[] pairs) {
        if (pairs.Length != 12 || pairs.Distinct().Count() != 12) return false;
        for (int i = 0; i < pairs.Length; i += 2) {
            if (!(pairs[i] is int) || !(pairs[i+1] is int)) return false;
            int left = (int)pairs[i], right = (int)pairs[i+1];
            if (left < 0 || left >= 12 || right < 0 || right >= 12 || deck[left] != deck[right]) return false;
        }
        return true;
    }
    static Dictionary<string,List<Rank>> Rankings(string user) {
        var tables = new Dictionary<string,List<Rank>>();
        var totals = db.accounts.ToDictionary(a => a.name,a => 0);
        foreach (string game in Games) {
            var records = db.attempts.Where(a => a.game == game && a.value.HasValue)
                .OrderBy(a => game == "blocks" ? -a.value.Value : a.value.Value).ThenBy(a => a.finished == 0 ? a.start : a.finished).ToList();
            var ordered = records.GroupBy(a => a.name).Select(group => group.First()).ToList();
            var ranks = ordered.Select((a,i) => new Rank {name=a.name,rank=i+1,value=a.value.Value}).ToList();
            var points = ranks.ToDictionary(r => r.name,r => Math.Min(r.rank,11));
            foreach (string name in totals.Keys.ToList()) totals[name] += points.ContainsKey(name) ? points[name] : 11;
            tables[game] = ranks.Where(r => r.rank <= 10 || r.name == user).ToList();
        }
        var total = totals.OrderBy(pair => pair.Value).ThenBy(pair => pair.Key,StringComparer.Ordinal).ToArray();
        int lastRank = 0;
        tables["total"] = total.Select((pair,i) => {
            if (i == 0 || total[i-1].Value != pair.Value) lastRank = i+1;
            return new Rank {name=pair.Key,rank=lastRank,value=pair.Value};
        }).ToList();
        return tables;
    }

    const int Width = 8, Height = 13;
    static readonly int[][] Shapes = {
        new[]{0,0,1,0,0,1},new[]{0,0,1,0,2,0},new[]{0,0,0,1},new[]{0,0,1,0,1,1,2,1},new[]{0,0,1,0,2,0,1,1}
    };
    static readonly int[] PieceOrder = {0,1,2,4,3,1,0,2,3,4};
    static bool Fits(bool[,] field,int x,int y,int[] shape) {
        for (int i=0;i<shape.Length;i+=2) {
            int a=x+shape[i], b=y+shape[i+1];
            if (a<0 || a>=Width || b<0 || b>=Height || field[b,a]) return false;
        }
        return true;
    }
    static int BlockScore(object[] actions,long elapsed) {
        Require(actions.Length <= 4400 && actions.Length <= 12 + elapsed/22,400,"블록 입력 내역을 확인할 수 없어.");
        bool[,] field = new bool[Height,Width];
        int piece=0, x=3, y=0, score=0;
        int[] shape=Shapes[PieceOrder[piece]];
        bool ended=false;
        foreach (object entry in actions) {
            Require(!ended,400,"블록 입력 내역이 종료 시점과 맞지 않아.");
            switch (entry as string) {
                case "left": if (Fits(field,x-1,y,shape)) x--; continue;
                case "right": if (Fits(field,x+1,y,shape)) x++; continue;
                case "rotate":
                    int[] rotated = new int[shape.Length];
                    int maxY = Enumerable.Range(0,shape.Length/2).Max(i => shape[i*2+1]);
                    for (int i=0;i<shape.Length;i+=2) { rotated[i]=maxY-shape[i+1]; rotated[i+1]=shape[i]; }
                    if (Fits(field,x,y,rotated)) shape=rotated;
                    continue;
                case "down": if (Fits(field,x,y+1,shape)) { y++; continue; } break;
                case "drop": while (Fits(field,x,y+1,shape)) y++; break;
                default: throw new ClientError(400,"블록 입력 내역을 확인할 수 없어.");
            }
            for (int i=0;i<shape.Length;i+=2) field[y+shape[i+1],x+shape[i]]=true;
            int target=Height-1;
            for (int row=Height-1;row>=0;row--) {
                if (Enumerable.Range(0,Width).All(col => field[row,col])) continue;
                for (int col=0;col<Width;col++) field[target,col]=field[row,col];
                target--;
            }
            int removed=target+1;
            for (;target>=0;target--) for (int col=0;col<Width;col++) field[target,col]=false;
            score += removed*removed*100;
            x=3; y=0; shape=Shapes[PieceOrder[++piece%PieceOrder.Length]];
            ended=!Fits(field,x,y,shape);
        }
        Require(ended || elapsed >= 90000,400,"90초가 지나거나 블록이 천장에 닿으면 점수가 저장돼.");
        return score;
    }
}
