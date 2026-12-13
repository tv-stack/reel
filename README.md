# @js-stack/reel

Làm video bằng code. Mã nguồn mở, giấy phép MIT.

Mỗi khung hình là một hàm thuần của `frame`, vẽ trên GPU bằng `@tv-stack/renderer` (WebGL) trong
Chromium headless, mã hoá H.264 ngay trong trang bằng WebCodecs, không chụp màn hình từng khung.

Đang ở giai đoạn thử nghiệm (phase 0). Cách chạy, cấu trúc repo và quy tắc: [AGENTS.md](AGENTS.md).
Kết quả đo: [bench/RESULTS.md](bench/RESULTS.md).

```sh
pnpm install
pnpm reel render bench/reel/scenes/title.ts -o out/title.mp4
pnpm reel still bench/reel/scenes/title.ts --frame 60 -o out/title-60.png
```
