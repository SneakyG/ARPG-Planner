# ARPG Planner

Trang tra cứu meta cho **Path of Exile**, **Path of Exile 2** và **Torchlight: Infinite**, chạy miễn phí trên **GitHub Pages**. Dữ liệu được **GitHub Actions** cập nhật tự động.

| Trang | Nội dung | Nguồn | Tần suất |
|---|---|---|---|
| Mùa giải | Tên mùa, patch, ngày, cơ chế mới, buff/nerf, livestream Twitch | PoE 1/PoE 2: poe.ninja + web · TLI: web, AI tóm tắt | Mỗi ngày (live: 30 phút) |
| Build | Starter, Trend và lọc theo giá; link guide, hướng dẫn chi tiết cho 5 build Starter và 3 build Trend đầu | Web (tier list) + AI | Mỗi ngày |
| Farm | Lộ trình farm Starter → Mid → Endgame | Web + AI (PoE 1/PoE 2 kèm giá poe.ninja) | Mỗi ngày |
| Item Trend | Món tăng giá / giao dịch nhiều / giá trị cao | PoE 1 (Chaos/Divine) và PoE 2 (Exalted/Divine): poe.ninja, không cần AI · TLI: web + AI | PoE 3 giờ · TLI mỗi ngày |
| Trạng thái | Lần chạy gần nhất, mục nào lỗi | `docs/data/meta.json` | — |

## Đưa lên GitHub (làm 1 lần)

### 1. Tạo repo và push

Tạo repo mới trên https://github.com/new (ví dụ `arpg-planner`, chọn **Public**, không tick thêm README). Trong thư mục dự án, chạy:

```bash
mkdir .github\workflows
move update.yml .github\workflows\update.yml
git init
git add .
git commit -m "ARPG Planner"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/arpg-planner.git
git push -u origin main
```

> GitHub Pages miễn phí cần repo **Public**. Repo Private cần gói GitHub Pro.

### 2. Thêm AI key miễn phí

Lấy key Gemini miễn phí tại https://aistudio.google.com → **Get API key**.

Trong repo: **Settings → Secrets and variables → Actions → New repository secret**

- Name: `GEMINI_API_KEY`
- Secret: dán key vào

Key nằm trong GitHub Secret nên không xuất hiện trên trang web công khai.

<details>
<summary>Dùng Groq / OpenRouter thay cho Gemini</summary>

- Secret `OPENAI_API_KEY`: key của Groq hoặc OpenRouter.
- Tab **Variables**: thêm `AI_PROVIDER` = `openai`, `OPENAI_BASE_URL` = `https://api.groq.com/openai/v1` (hoặc `https://openrouter.ai/api/v1`), `OPENAI_MODEL` = tên model miễn phí.
- Nếu Groq báo vượt giới hạn token, giảm `ai.maxContextChars` trong `config.json` xuống khoảng 15000.
</details>

### 3. Bật GitHub Pages

**Settings → Pages → Build and deployment → Source: GitHub Actions**

### 4. Chạy lần đầu

**Actions → Update data → Run workflow → Run**. Khoảng 3–8 phút sau, trang có tại:

```
https://<tên-bạn>.github.io/arpg-planner/
```

Nếu Actions hỏi bật workflow, bấm **I understand… enable them**.

## Cập nhật

- **Tự động:** giá PoE mỗi 3 giờ; nội dung còn lại mỗi ngày lúc ~05:40 sáng giờ Việt Nam.
- **Ngay lập tức:** bấm **Cập nhật ngay** trên trang, GitHub mở workflow, bấm **Run workflow**, rồi chọn:
  - **scope**: `prices` chỉ lấy giá (nhanh), `meta` chỉ cập nhật nội dung AI, `craft` chỉ cập nhật tab Đồ & Craft (3 nhánh), `live` chỉ làm mới livestream, `all` tất cả.
  - **game**: `poe` (PoE 1), `poe2` (PoE 2), `tli` (Torchlight) hoặc `all`. Chọn một game thì chỉ file của game đó bị ghi lại; dữ liệu game khác giữ nguyên.
- Nút **Tải lại** trên trang chỉ đọc lại dữ liệu của game đang chọn.
- GitHub tự tắt lịch chạy nếu repo không có hoạt động trong 60 ngày. Khi đó vào Actions bấm bật lại.

## Ba game và cách dữ liệu được tách riêng

| Game | Mã (`gameId`) | Đường dẫn trên trang | File dữ liệu |
|---|---|---|---|
| Path of Exile 1 | `poe` (bí danh `poe1`) | `#/poe/...` hoặc `#/poe1/...` | `docs/data/poe-*.json`, `docs/data/seed/poe.json` |
| Path of Exile 2 | `poe2` | `#/poe2/...` | `docs/data/poe2-*.json`, `docs/data/seed/poe2.json` |
| Torchlight: Infinite | `tli` (bí danh `torchlight`) | `#/tli/...` hoặc `#/torchlight/...` | `docs/data/tli-*.json`, `docs/data/seed/tli.json` |

- Mã lưu trữ của PoE 1 và TLI vẫn là `poe` / `tli` như cũ để không mất dữ liệu và link đã có; `poe1` / `torchlight` là bí danh dùng được trong URL và lệnh `--game`.
- Mỗi lần cập nhật một game chỉ ghi file `<gameId>-*.json` và dòng trạng thái `<gameId>:*` trong `meta.json`. Livestream lưu theo từng game trong `live.json` (`games.poe`, `games.poe2`, `games.tli`).
- Chưa có dữ liệu cập nhật thì trang dùng `docs/data/seed/<gameId>.json` (dữ liệu mẫu) và hiện banner nhắc chạy cập nhật cho đúng game đó.

### Mọi khác biệt giữa các game nằm ở `lib/games.js`

Mỗi game có một mục, gồm: tên hiển thị, `ninja` (realm `poe1`/`poe2`, danh sách category, đơn vị giá, ngưỡng lọc), quy tắc patch hợp lệ (`patchOk` / `patchWrong`), bộ lọc URL của game khác (`otherGameUrl`), câu lệnh nhận diện cho AI (`identity`), câu tìm kiếm (`queries`), từ ngữ trang Farm (`farm`), danh sách trang uy tín (`trusted`), link tra wiki, tên danh mục Twitch (`twitch`). Phía giao diện có bản tương ứng ngắn gọn ở đầu `docs/app.js` (`const GAMES`).

### Khi PoE 2 có league / patch mới

Thường **không cần sửa gì**: workflow hằng ngày tự lấy tên league từ poe.ninja (`/poe2/api/economy/leagues`), AI tra patch notes, tier list và chiến lược farm mới, rồi lưu thành mùa mới (mùa cũ vẫn giữ trong ô chọn mùa ở Build Starter). Chỉ cần sửa khi:

| Tình huống | Sửa ở đâu |
|---|---|
| poe.ninja thêm/đổi category giá PoE 2 (xem https://poe.ninja/docs/api) | `lib/games.js` → `poe2.ninja.exchange` (category dạng exchange) và `config.json` → `poe2.categories` (category muốn hiện) |
| Muốn AI luôn đọc một tier list / guide cụ thể | `config.json` → `sources.poe2.builds` / `farm` / `season` |
| GGG đổi cách đánh số (ví dụ 2.x) | `lib/games.js` → `poe2.patchOk` / `patchWrong` (hiện tại: PoE 2 = 0.x–2.x, PoE 1 = 3.x) |
| Twitch đổi tên danh mục | `lib/games.js` → `poe2.twitch` |
| Muốn dữ liệu mẫu mới khi đổi mùa | sửa `docs/data/seed/poe2.json` (không bắt buộc) |

Chạy riêng PoE 2 trên máy: `node scripts/update.js --game poe2` (thêm `--scope prices` để chỉ lấy giá).

### Thêm một game thứ 4

1. Thêm một mục vào `GAMES` trong `lib/games.js`.
2. Thêm mục tương ứng vào `const GAMES` đầu `docs/app.js`, và một nút `data-g="<id>"` trong `docs/index.html`.
3. Tạo `docs/data/seed/<id>.json` (có thể chỉ gồm `season`, `builds`, `farm`, `items` rỗng).
4. Thêm `<id>` vào lựa chọn `game` trong `.github/workflows/update.yml`.

## Cẩm nang (Path of Exile 2)

Tab **Cẩm nang** chỉ hiện khi chọn Path of Exile 2. Nội dung nằm ở `docs/data/handbook/poe2.json` và do bạn tự sửa. Workflow cập nhật không ghi đè file này. Phần hiển thị nằm ở `docs/handbook.js`, không chứa nội dung.

### Cấu trúc file

```json
{
  "meta": { "version": "1.0", "leagueName": "…", "lastUpdated": "YYYY-MM-DD", "title": "…", "intro": "…",
            "disclaimer": "…", "mapperStart": "p5", "footer": "…" },
  "sections": [
    { "id": "p3", "num": "3", "title": "Campaign Act 1–4", "icon": "🗺", "audience": ["Newbie"],
      "status": "partial | pending (bỏ trống nếu đã đủ)", "blocks": [ … ] }
  ]
}
```

Các loại `blocks` (chữ trong `text` hỗ trợ `**đậm**` và `` `code` ``):

| type | Trường | Hiển thị |
|---|---|---|
| `p` | `text` | Đoạn văn |
| `heading` | `text` | Tiêu đề nhỏ trong một phần |
| `list` | `items`, `ordered` (tuỳ chọn) | Danh sách |
| `table` | `columns`, `rows` | Bảng; trên điện thoại tự chuyển thành thẻ |
| `callout` | `text`, `tone`: `info`/`tip`/`warn`, `title` (tuỳ chọn) | Khung lưu ý |
| `patch-note` | `version`, `text` | Khung màu cam có nhãn "Bản x.y". Dùng cho mọi dòng kiểu "1.0: …" |
| `steps` | `title`, `steps` | Các bước đánh số (ví dụ craft) |
| `checklist` | `id`, `title`, `items: [{id, text}]` | Ô tick, lưu trên trình duyệt |
| `streamers` | `items: [{name, focus, classes, pros, cons}]` | Thẻ streamer |
| `accordion` | `title`, `summary`, `open`, `blocks` | Mục thu gọn chứa các block khác (Act 1, Act 2, Nhóm farm…) |

### Thêm hoặc sửa một mục

1. Mở `docs/data/handbook/poe2.json`, tìm phần theo `id` (`p1`…`p8`, `setup`, `summary`).
2. Thêm block vào `blocks`. Khi phần đã đủ nội dung, xoá dòng `"status"`.
3. Chạy `node scripts/check-handbook.js poe2` để kiểm tra lỗi (thiếu trường, trùng id, bảng lệch cột).
4. Upload file lên GitHub. Trang đổi sau lần deploy kế tiếp (commit vào `docs/` sẽ tự deploy).

### Khi ra bản hoặc league mới (ví dụ 1.1)

1. Chạy `node scripts/check-handbook.js poe2`: script liệt kê mọi `patch-note` kèm phần chứa nó.
2. Với từng lưu ý: sửa nội dung, đổi `version` thành `1.1`, hoặc xoá nếu không còn đúng.
3. Đổi `meta.version`, `meta.leagueName`, `meta.lastUpdated`.
4. Checklist của người đọc lưu theo game + version + league, nên đổi version là mọi checklist tự bắt đầu lại từ đầu. Mỗi checklist cũng có nút "Đặt lại".

Muốn giữ tiến độ checklist qua bản mới: đừng đổi `id` của checklist và item, và giữ nguyên `meta.version` (chỉ sửa nội dung).

Thêm cẩm nang cho game khác: tạo `docs/data/handbook/<gameId>.json` cùng cấu trúc, rồi thêm `handbook: 'data/handbook/<gameId>.json'` vào game đó trong `const GAMES` ở đầu `docs/app.js`.

## Craft (hướng dẫn craft đồ, cả 3 game)

| Phần | File |
|---|---|
| Schema, kiểm tra dữ liệu AI, prompt riêng cho từng game, tìm kiếm | `docs/craft-core.js` (dùng chung cho trang và script Node) |
| Giao diện tab Craft | `docs/craft.js`, phần `Craft` cuối `docs/app.css` |
| Dữ liệu mẫu | mục `craft` trong `docs/data/seed/<game>.json` |
| Dữ liệu cập nhật | `docs/data/<game>-craft.json` (workflow ghi, không sửa tay) |
| Bước cập nhật | `refreshCraft` trong `lib/tasks.js`; câu tìm kiếm ở `queries.craft` trong `lib/games.js`; trang luôn đọc ở `sources.<game>.craft` trong `config.json` |

- **Cập nhật riêng Craft:** Run workflow, chọn scope = `craft` và game cần làm mới. Trên máy: `node scripts/update.js --scope craft --game poe2`. Lịch hằng ngày cũng chạy bước này.
- **Khi nào dữ liệu cũ được giữ:** AI trả sai JSON, dưới 5 công thức hợp lệ, hoặc thiếu một trong 3 giai đoạn. Lỗi hiện trong tab Craft và trang Trạng thái.
- **Cùng mùa:** công thức mới được xếp trước, công thức cũ của mùa đó giữ lại (tối đa 30). **Mùa mới:** danh sách được thay hoàn toàn.
- **Lưu trên trình duyệt:** `arpg-craft:<poe1|poe2|torchlight>:fav` và `:custom`. Mục yêu thích giữ bản sao riêng nên không mất khi đổi mùa.
- **Tạo guide riêng:** người xem nhập Gemini key của chính họ, trình duyệt gọi thẳng Google. Không đặt key vào file nào trong `docs/`, vì trang và repo đều công khai.

### Mua đồ (cùng tab với Craft)

- Đường dẫn: `#/<game>/craft/buy`. Dữ liệu: `docs/data/<game>-trade.json`, mẫu ở mục `trade` trong `docs/data/seed/<game>.json`.
- scope `craft` cập nhật cả hai: công thức craft và hướng dẫn mua. Mỗi phần lỗi riêng thì chỉ phần đó giữ dữ liệu cũ.
- Prompt theo game: `BUY_RULES` trong `docs/craft-core.js`. Mức ngân sách của bộ lọc: `TIER_HINT` cùng file. Câu tìm kiếm: `queries.trade` trong `lib/games.js`. Trang luôn đọc: `sources.<game>.trade` trong `config.json`.
- Hướng dẫn nhắc tới trang bán đồ bằng tiền thật hoặc hệ trade của game khác bị loại tự động.
- Lưu trên trình duyệt: `arpg-trade:<poe1|poe2|torchlight>:fav` và `:custom`.

### Tự farm (cùng tab)

- Đường dẫn: `#/<game>/craft/farm`. Dữ liệu: `docs/data/<game>-target.json`, mẫu ở mục `target` trong `docs/data/seed/<game>.json`.
- Prompt theo game: `TARGET_RULES` trong `docs/craft-core.js`. Câu tìm kiếm: `queries.target` trong `lib/games.js`. Trang luôn đọc: `sources.<game>.target` trong `config.json`.
- Lưu trên trình duyệt: `arpg-target:<poe1|poe2|torchlight>:fav` và `:custom`.
- scope `craft` cập nhật cả 3 nhánh Craft, Mua đồ, Tự farm.

**Đổi mùa:** chạy workflow với scope = `all` (hoặc `meta`) và game cần đổi. Bước Mùa giải lấy tên mùa mới trước, rồi Craft viết công thức cho mùa đó. Chỉ sửa `RULES` (craft), `BUY_RULES` (mua đồ), `TARGET_RULES` (tự farm) trong `docs/craft-core.js` khi game đổi hẳn hệ craft, cách trade hoặc nguồn drop.

## Gợi ý từ poe.ninja (Ninja Gear Sync)

Khối **Gợi ý từ poe.ninja** nằm trong từng build và từng thẻ Craft / Mua đồ / Tự farm, chỉ cho Mid-game và Endgame. Leveling luôn khóa. Không có gì tự ghi đè: phải bấm **Áp dụng** trong cửa sổ so sánh, và hoàn tác được. Lựa chọn chỉ lưu trên trình duyệt.

| Việc | File |
|---|---|
| Quy tắc: slot, giai đoạn, độ tin cậy, đọc item PoB, kiểm tra snapshot | `docs/ninja-core.js` (dùng chung cho trang và Node) |
| Giao diện, duyệt, hoàn tác, bộ nhớ trình duyệt | `docs/ninja.js` |
| Tạo `docs/data/<game>-ninja.json` | `lib/ninja-gear.js`, bước `ninja` trong `scripts/update.js` |

- **Nguồn tự động:** giá Unique từ API economy của poe.ninja, ghép với các Unique mà guide của build nhắc tới. Không dùng AI để chọn món. Chạy cùng các scope `prices`, `meta`, `craft`, `all`; trang guide được quét lại sau 20 giờ.
- **Không có % ladder tự động:** poe.ninja không cho bên thứ ba dùng API builds/character/PoB (https://poe.ninja/docs/api). Đừng thêm lệnh gọi tới các API đó. Muốn có tỷ lệ dùng, bấm **Nhập mã PoB** và dán mã của vài nhân vật; mã được đọc ngay trên trình duyệt.
- **Game:** `poe` và `poe2` có dữ liệu. `tli` hiện "Chưa hỗ trợ auto-sync". Khai báo ở `ADAPTERS` trong `docs/ninja-core.js`.
- **Không cần proxy hay API key mới:** GitHub Actions gọi poe.ninja, trang chỉ đọc file JSON cùng tên miền nên không vướng CORS. Nút **Đồng bộ poe.ninja** đọc lại file này; muốn lấy giá mới hơn thì chạy workflow với scope `prices`.
- **Khóa trình duyệt:** `ninja_cache_`, `ninja_dismissed_`, `ninja_applied_history_`, `ninja_pob_` + `poe1` / `poe2` / `torchlight`.

## Chạy trên máy (tuỳ chọn)

Cần Node.js 18+.

```bash
# Xem trước trang: http://localhost:5178
node scripts/preview.js

# Cập nhật dữ liệu trên máy (key đặt qua biến môi trường)
set GEMINI_API_KEY=AIza...        # Windows CMD
node scripts/update.js            # hoặc --scope prices / --scope meta
```

Hoặc tạo `config.local.json` (đã nằm trong `.gitignore`, không bị push):

```json
{ "ai": { "gemini": { "apiKey": "AIza..." } } }
```

## Tuỳ chỉnh (`config.json`)

- `poe.categories` / `poe2.categories`: loại item lấy từ poe.ninja cho từng game; `poe.minValue` / `poe2.minValue`: ngưỡng lọc "Đang tăng giá" (Chaos cho PoE 1, Exalted cho PoE 2). Loại item PoE 1 (Currency, Fragment, Scarab, Essence, DivinationCard, Omen, AllflameEmber, …).
- `sources`: URL tier list/guide bạn tin tưởng cho từng game, AI sẽ luôn đọc các trang này.
- `guidesTopN`, `guidesMaxAgeDays`: số build được viết hướng dẫn chi tiết và bao lâu thì viết lại.
- `prompts/system-prompt.txt`: prompt dùng để viết hướng dẫn build. Sửa file này để đổi cấu trúc.
- `trust`: danh sách trang uy tín cho link farm. Mặc định đã có sẵn, không cần thêm. Muốn đổi thì thêm vào `config.json`:

```json
"trust": {
  "poe": ["pathofexile.com", "poewiki.net", "poedb.tw", "poe.ninja", "maxroll.gg", "mobalytics.gg", "poe-vault.com"],
  "tli": ["torchlight.xd.com", "maxroll.gg", "mobalytics.gg"],
  "blocked": ["mmoexp.com", "mmogah.com", "u4gm.com", "timesaver.gg"]
}
```

## Livestream Twitch (trang Mùa giải)

Trang Mùa giải có khung xem stream đông người xem nhất của game đang chọn, và lưới thumbnail các kênh đang live (bấm để đổi kênh).

**Cài đặt (1 lần):**

1. Tài khoản Twitch cần bật xác thực 2 bước (Settings → Security and Privacy → Two-Factor Authentication).
2. Vào https://dev.twitch.tv/console → **Register Your Application**:
   - Name: tên bất kỳ, ví dụ `arpg-planner-<tên-bạn>`
   - OAuth Redirect URLs: `http://localhost`
   - Category: `Website Integration`, Client Type: `Confidential`
3. Bấm **Manage** → chép **Client ID**, bấm **New Secret** → chép **Client Secret**.
4. Trong repo: **Settings → Secrets and variables → Actions** → thêm 2 secret `TWITCH_CLIENT_ID` và `TWITCH_CLIENT_SECRET`.
5. **Actions → Update data → Run workflow**, chọn `live`.

**Tuân thủ điều khoản Twitch:**

- Video chỉ phát qua player chính thức của Twitch, kích thước tối thiểu 400×300, không che player, khai báo `parent` là domain của trang. Màn hình hẹp hơn thì chỉ hiện ảnh và link sang Twitch.
- Danh sách live được lấy mỗi ~30 phút trong lúc deploy, ghi thẳng vào trang và **không commit vào git** (`docs/data/live.json` nằm trong `.gitignore`). Twitch chỉ cho lưu tạm dữ liệu API tối đa 24 giờ; trang tự ẩn dữ liệu cũ hơn 24 giờ.
- Thumbnail tải trực tiếp từ máy chủ Twitch, không sao chép.
- YouTube: chỉ có link tìm live trên YouTube, không dùng YouTube Data API (API này đòi chính sách quyền riêng tư và hiển thị thương hiệu theo quy chuẩn riêng).

## Pet → Build (Torchlight: Infinite)

Chọn 3 Battle Pactspirit, trang xếp hạng build phù hợp trong mùa hiện tại (tick "Tìm cả mùa cũ" để tìm rộng hơn).

- Danh sách Pactspirit (tên, nhóm, độ hiếm, ảnh) lấy từ https://tlidb.com/en/Pactspirit mỗi ngày, không cần AI.
- Mỗi build TLI có nhãn loại sát thương (attack, spell, persistent, summon, fire, cold, lightning, erosion) và danh sách Pactspirit mà guide khuyên dùng (nếu có), do AI trích từ nguồn khi cập nhật build.
- Cách chấm: pet được guide khuyên dùng +5 · cùng nhóm với loại sát thương của build +3 · Survival/Elixir +1 · khác loại −1.
- Link có dạng `#/tli/pets/Tên 1~Tên 2~Tên 3`, gửi cho bạn bè là mở đúng bộ pet đó.

## Build theo mùa

Build được lưu theo từng mùa. Khi mùa mới bắt đầu, lần cập nhật kế tiếp tạo danh sách mới, còn danh sách mùa cũ được giữ lại. Trên trang Build: chọn mùa ở ô thứ hai (hoặc "Tất cả mùa") và gõ tên build/class/hero vào ô tìm kiếm. Mỗi thẻ build có nhãn mùa.

## Build: Starter, Trend và Budget

Một tab, bốn cách xem: `#/<game>/builds`, `/builds/starter`, `/builds/trend`, `/builds/budget`. Build có trong cả hai danh sách chỉ hiện một thẻ với cả hai nhãn.

**Chỉnh mốc giá:** sửa `BUDGETS` ở đầu `docs/builds-core.js`. Bộ lọc, nhóm giá và prompt AI cùng đọc số này.

| Game | Rẻ | Tầm trung | Cao cấp | Đơn vị |
|---|---|---|---|---|
| `poe` | tới 10 | 10–100 | trên 100 | divine |
| `poe2` | tới 1 | 1–20 | trên 20 | divine |
| `tli` | tới 500 | 500–5.000 | trên 5.000 | FE |

`cheap` là mức cao nhất còn gọi là Rẻ, `high` là mức mà trên đó gọi là Cao cấp. Số trong bảng là quy ước ban đầu, nên chỉnh theo kinh tế từng mùa. Sửa xong thì trang đổi ngay sau khi deploy, không cần chạy lại AI.

- **Giá của build:** chỉ hiện con số khi guide có nêu và câu trích có thật trong nguồn. Không có thì xếp nhóm theo mức vốn (Thấp / Trung bình / Cao) và ghi rõ là mốc của nhóm.
- **Nhãn biến động:** theo giá 7 ngày trên poe.ninja của các Unique mà guide nhắc tới, bỏ qua món quá rẻ so với cả bộ. Trên 30% là Dễ FOMO, trên 10% là Đang tăng, dưới −15% là Đang giảm. TLI không có giá công khai nên chỉ có nhãn khi guide nói rõ. Ngưỡng ở hàm `volatility`.
- **Trend:** bước `trend` (scope `meta` hoặc `all`) đọc các trang ở `sources.<game>.trend` trong `config.json` và kết quả tìm kiếm, bỏ trang không nói về mùa hiện hành. Lưu ở `docs/data/<game>-trend.json`. Lỗi hoặc dưới 3 build thì giữ danh sách cũ. Không gọi API ladder của poe.ninja.
- **Đổi mùa:** kiểm tra lại link trong `sources.poe.trend`, vì trang của Vtomes viết riêng cho 3.30. Link cũ không gây lỗi, chỉ bị bỏ qua.
- **Số hướng dẫn AI viết cho build Trend:** `guidesTrendN` trong `config.json`.
- **Trình duyệt:** `arpg-build-cache:` (bản tải gần nhất) và `arpg-build-fav:` (build đã lưu) + `poe1` / `poe2` / `torchlight`.

## Link ở trang Farm

- **Điểm farm**: map/khu vực cụ thể. Nhãn `NGUỒN` nghĩa là link lấy từ trang uy tín; nhãn `TRA WIKI` mở trang tra cứu (poewiki.net cho PoE, Maxroll cho TLI).
- **Link tham khảo**: chỉ giữ link vừa xuất hiện trong trang nguồn, vừa thuộc danh sách uy tín. Trang bán currency/boost bị loại.
- **Cây Atlas Passive / Setup**: mỗi kiểu farm có link cây atlas (poeplanner.com, pathofexile.com…) lấy từ nguồn uy tín, mặc định có trang *Atlas Passive Skill Tree Strategies* của PoE Vault. Kiểu farm nào chưa có cây thì có link tìm video atlas tree trên YouTube.
- **Ảnh xem trước**: GitHub Actions mở từng link cây atlas bằng trình duyệt ẩn và chụp màn hình, lưu ở `docs/data/img/`. Mỗi link chỉ chụp 1 lần; link YouTube dùng thumbnail của video. Link chụp lỗi sẽ thử lại sau 1 ngày. Chụp lại từ đầu: xoá `docs/data/img/index.json`.

## Cách AI tra cứu

1. Tìm web qua DuckDuckGo (dự phòng Bing), không cần key, và đọc thêm các URL trong `sources`.
2. Tải nội dung trang, gửi cho AI miễn phí, yêu cầu chỉ dùng thông tin trong nguồn.
3. Link guide AI trả về được đối chiếu với nội dung trang; link không có trong nguồn bị loại.

## Khi có lỗi

Xem trang **Trạng thái** hoặc log trong tab Actions.

- **Bỏ qua: chưa có AI key**: chưa thêm secret `GEMINI_API_KEY`.
- **Không tải được trang nguồn nào**: công cụ tìm kiếm có thể chặn máy chủ GitHub. Thêm URL nguồn cố định vào `config.json → sources`.
- **HTTP 403/429 từ poe.ninja**: điền `contact` trong `config.json` (poe.ninja khuyến nghị) và thử lại sau.
- **Gemini 429**: hết quota free trong ngày, workflow tự thử model tiếp theo; quota reset lúc nửa đêm giờ Pacific.
