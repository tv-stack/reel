# @js-stack/reel

Làm video bằng code. Mã nguồn mở, giấy phép MIT.

Mỗi khung hình là một hàm thuần của `frame`, vẽ trên GPU bằng `@tv-stack/renderer` (WebGL) trong
Chromium headless, mã hoá H.264 (và AAC cho âm thanh) ngay trong trang bằng WebCodecs, rồi ghép
thành MP4. Không chụp màn hình từng khung.

Giai đoạn 1 (MVP). Tài liệu API đầy đủ: [packages/reel/README.md](packages/reel/README.md). Cấu
trúc repo và quy tắc cho agent: [AGENTS.md](AGENTS.md). Kết quả đo: [bench/RESULTS.md](bench/RESULTS.md).

## Bắt đầu nhanh

Cần Node 22.18 trở lên và một Chromium (`REEL_CHROME=/đường/dẫn/chrome`, hoặc
`npx playwright install chromium-headless-shell`).

```sh
pnpm install
```

```ts
// intro.ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150, background: "#101820",
  setup(stage) {
    const title = stage.node({ x: 160, y: 440, w: 1600, text: "Hello", fontSize: 140, color: "#ffffff" });
    const bar = stage.node({ x: 160, y: 620, h: 12, radius: 6, color: "#ff7a00" });
    return (frame) => {
      title.alpha = interpolate(frame, [0, 15, 135, 149], [0, 1, 1, 0]);
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-900, 160]);
      bar.w = interpolate(frame, [10, 60], [0, 900], { easing: Easing.out(Easing.cubic) });
    };
  },
});
```

```sh
pnpm reel still intro.ts --frame 30 -o frame.png   # một khung: ~0,5 s lần đầu, dưới 0,1 s các lần sau (daemon)
pnpm reel render intro.ts -o intro.mp4             # cả video
```

Có thêm: `Sequence`/`Series`, âm thanh (offset, cắt, âm lượng, fade), kiểm tra chữ tràn,
viết cảnh bằng Solid (`@js-stack/reel/solid`) và render ngay trong trình duyệt
(`@js-stack/reel/browser`). Xem [packages/reel/README.md](packages/reel/README.md).
