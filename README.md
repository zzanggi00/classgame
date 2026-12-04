# 학년말 오락실

## 인터넷에서 배포

GitHub에 소스를 올리고 Vercel에 연결하면 공개 게임 주소가 생긴다. 온라인 계정과 도전 기록은 Supabase에 저장된다. 기존 로컬 계정과 기록은 온라인에 자동으로 옮겨지지 않으므로 온라인에서는 새로 가입한다. 온라인 비밀번호는 8자 이상이다.

### 1. Supabase 준비

1. [Supabase 대시보드](https://supabase.com/dashboard)에서 이 게임용 프로젝트를 만든다. **Data API**가 켜져 있어야 한다.
2. 프로젝트의 **SQL Editor → New query**에 [supabase/schema.sql](supabase/schema.sql) 전체를 붙여넣고 **Run**을 누른다.
3. **Connect**에서 프로젝트 URL을, **Settings → API Keys**에서 `sb_secret_`으로 시작하는 **Secret key**를 확인한다. 키는 Vercel 서버 환경 변수에만 입력한다. [Supabase API 키 안내](https://supabase.com/docs/guides/getting-started/api-keys)

### 2. GitHub에 소스 올리기

새 저장소를 만든다. 저장소가 **Private**이어도 게임 주소는 공개할 수 있다. 브라우저에서 **uploading an existing file**을 누른다. 기존 저장소에서는 **Add file → Upload files**를 사용한다. 다음 파일과 폴더를 저장소 최상단에 올린다. [GitHub 파일 업로드 안내](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)

- 파일 `index.html`, `app.js`, `style.css`, `package.json`, `vercel.json`, `.gitignore`, `README.md`
- 폴더 `api/`, `lib/`, `scripts/`, `supabase/`
- Windows 실행 파일도 저장소에 보관하려면 `ArcadeServer.cs`, `start.ps1`, `오락실 시작.cmd`를 추가한다.

`arcade-data/`는 로컬 계정과 기록이 있는 폴더라 업로드 목록에서 제외한다.

### 3. Vercel에 연결하고 공개 주소 확인

1. [Vercel 대시보드](https://vercel.com/dashboard)에서 **Add New → Project**를 선택한다. GitHub를 연결하고 게임 저장소를 **Import**한다. 저장소가 목록에 없으면 GitHub 연결 설정에서 해당 저장소 접근을 허용한다. [Vercel Git 연결 안내](https://vercel.com/docs/git)
2. **Framework Preset**은 **Other**, **Root Directory**는 저장소 최상단으로 둔다. 빌드 명령 `npm run build`와 출력 폴더 `dist`는 `vercel.json`에 설정되어 있다.
3. **Environment Variables**에서 아래 두 항목을 **Production**에 추가하고 **Deploy**를 누른다. 배포 후 추가했다면 **Deployments → Redeploy**로 반영한다. [Vercel 환경 변수 안내](https://vercel.com/docs/environment-variables)

   | 이름 | 값 |
   | --- | --- |
   | `SUPABASE_URL` | Supabase 프로젝트 URL. 예 `https://<프로젝트 ID>.supabase.co` |
   | `SUPABASE_SECRET_KEY` | Supabase의 `sb_secret_…` 키 |

4. Vercel 프로젝트의 **Domains**에서 Production 주소를 복사한다. 시크릿 창에서 주소를 열고, 별명으로 가입한 뒤 공식 도전 기록이 순위표에 나타나는지 확인한다. Vercel 로그인 화면이 보이면 **Settings → Deployment Protection**에서 Production 도메인의 보호 설정을 확인한다. [Vercel 배포 보호 안내](https://vercel.com/docs/deployment-protection)

Vercel 계정은 만 16세 이상이 사용할 수 있다. 만 16세 미만이면 선생님이나 보호자가 자신의 계정으로 배포한다. 참가자는 공유된 게임 주소에서 오락실 별명으로 가입한다. [Vercel 이용약관](https://vercel.com/legal/terms#1-age-and-eligibility)

## 이 컴퓨터에서 실행

프로젝트 폴더에서 `오락실 시작.cmd`를 더블클릭한다. Windows PowerShell에서는 다음 명령으로도 실행할 수 있다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

서버 창을 열어 둔 채 브라우저에서 http://localhost:8080/ 을 연다. 회원가입할 때 같은 비밀번호를 두 번 입력한다. 종료하려면 서버 창에서 Ctrl+C를 누른다. index.html을 직접 열거나 VS Code Live Server로 열면 연습할 수 있다. 회원가입과 로그인은 오락실 서버 주소에서 한다.

## 같은 교실에서 함께 접속

1. 학교에서 허용한 같은 내부 네트워크에 호스트 PC와 학생 기기를 연결한다.
2. 호스트의 관리자 권한 Windows PowerShell에서 아래 명령을 실행한다. 학교 네트워크 설정에 따라 TCP 8080 인바운드 연결 허용이 필요하다.
3. 호스트 PC에서 `ipconfig`로 확인한 IPv4 주소를 학생들에게 안내한다. 예를 들어 IPv4가 `192.168.0.15`라면 학생은 `http://192.168.0.15:8080/`을 연다. 행사 중 서버 창을 열어 둔다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -Lan
```

이 서버는 내부 교실 네트워크용 HTTP 서버다. 학생은 별명과 이 게임 전용 비밀번호를 사용한다.

## 로컬 기록

슬라이드 퍼즐, 미니 스도쿠, 색 네모로직, 노노그램, 스카이스크래퍼의 공식 도전마다 각 종목의 20개 문제 중 하나가 나온다. 같은 종목의 최근 19회에 나온 문제는 제외한다. 배포를 업데이트할 때는 `lib/puzzle-catalog.json`도 함께 올린다.

계정과 공식 도전은 호스트의 `arcade-data/records.json`에 저장된다. 회원가입은 이름 중복 여부를 확인하고 비밀번호는 솔트를 추가한 해시로 저장한다. 게임 순위표에는 최고기록 10명과 로그인한 학생의 기록이 표시된다. 종합 순위는 전체 가입 학생의 7종목 순위 점수를 더해 계산한다.
