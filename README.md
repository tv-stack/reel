# @js-stack/reel

Làm video bằng code. Mã nguồn mở: AGPL-3.0, hoặc giấy phép thương mại (xem [Giấy phép](#giấy-phép)).

Mỗi khung hình là một hàm thuần của `frame`, vẽ trên GPU bằng `@js-stack/renderer` (WebGL) trong
Chromium headless, mã hoá H.264 (và AAC cho âm thanh) ngay trong trang bằng WebCodecs, rồi ghép
thành MP4. Không chụp màn hình từng khung.

Giai đoạn 2: dành cho agent (`reel sheet`, `reel check`, lỗi JSON có mã ổn định, skill, template).
Giai đoạn 3: studio và tốc độ (`reel preview` tải lại nóng giữ nguyên khung, render song song nhiều
trang ghép thành một MP4 không mã hoá lại, `--hw`, adapter React `@js-stack/reel/react`).
Giai đoạn 4: sẵn sàng ra mắt (render nhanh mặc định, `--deterministic` cho byte giống hệt, check
`text-covered` và `line-height-small`, trang tài liệu trong [docs/](docs/) — `pnpm docs:check`,
ví dụ chạy được trong [examples/](examples/), trang benchmark).
Tài liệu API đầy đủ: [packages/reel/README.md](packages/reel/README.md). Cấu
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
pnpm reel render intro.ts -o intro.mp4             # cả video (song song, số trang tự chọn theo số nhân)
pnpm build:studio && pnpm reel studio .            # studio: sửa lớp, thời gian và mã trong một cửa sổ (docs/guides/studio-vi.md)
pnpm reel preview .                                # trang xem trước ở http://localhost:3700: player, timeline, lỗi, sửa JSON
```

## Vòng lặp cho agent

```sh
pnpm reel init intro --template title     # bắt đầu từ template: title, showcase, trailer, stats
pnpm reel sheet intro/scene.ts            # 12 khung của cả video trong một ảnh, có số khung (~0,09 s khi daemon ấm)
pnpm reel check intro/scene.ts            # lỗi và cảnh báo: mã, khung, phần tử, file:dòng, cách sửa
pnpm reel render intro/scene.ts           # MP4
pnpm reel add-skills                      # cài skill cho agent vào .claude/skills và .agents/skills
```

Mọi lệnh có `--json`: kết quả, hoặc `{ "ok": false, "error": { "code", "message", "hint", "file",
"line" } }`. `--watch` vẽ lại `still`/`sheet`/`check` mỗi khi lưu file.

| `title` | `showcase` | `trailer` | `stats` |
| --- | --- | --- | --- |
| ![title](packages/reel/templates/title/still.jpg) | ![showcase](packages/reel/templates/showcase/still.jpg) | ![trailer](packages/reel/templates/trailer/still.jpg) | ![stats](packages/reel/templates/stats/still.jpg) |

Có thêm: `Sequence`/`Series`, âm thanh (offset, cắt, âm lượng, fade), kiểm tra chữ tràn,
blur có bán kính đổi theo khung (`stage.variableBlur`), viết cảnh bằng Solid
(`@js-stack/reel/solid`, có `Loop`, `Freeze`, `useProgress`, `useFade`) và render ngay trong trình duyệt
(`@js-stack/reel/browser`). Xem [packages/reel/README.md](packages/reel/README.md).

## Giấy phép

Mã của reel dùng hai giấy phép: [AGPL-3.0](LICENSE) (chỉ phiên bản 3), hoặc một giấy phép thương
mại của vie-stack ([COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)). Copyright vie-stack.

- **Video bạn render là của bạn.** Giấy phép áp lên mã của reel, không áp lên video, ảnh hay
  sheet mà nó tạo ra.
- **Template và ví dụ dùng MIT-0.** Các tệp `reel init` chép vào dự án của bạn và các ví dụ trong
  `examples/` có thể sửa, phát hành, giữ kín, không cần giữ thông báo bản quyền.
- **Công ty không đáp ứng được AGPL** (sản phẩm đóng, dịch vụ SaaS không công bố mã) xin giấy phép
  thương mại bằng một issue hoặc discussion trên vie-stack/reel có tiêu đề "Commercial license".
- Đóng góp được nhận theo AGPL-3.0, kèm quyền để vie-stack cấp chúng theo giấy phép thương mại
  ([CONTRIBUTING.md](CONTRIBUTING.md)).
