# Studio: `reel studio`

[English](studio.md)

```sh
reel studio scene.ts             # một composition
reel studio my-videos            # mọi composition trong một thư mục, chọn ở góc trên
reel studio . --port 3777        # cổng khác (0: cổng trống bất kỳ)
```

`reel studio` mở một trình dựng video trong trình duyệt, dành cho máy tính. Nó sửa chính các file
mã nguồn bạn viết: kéo một lớp là đổi `x` và `y` của nó trong `scene.ts`, còn mã bạn lưu thì hiện
ngay ở khung xem trước. Không có file dự án riêng. Nếu chỉ cần trình phát, dùng
[`reel preview`](preview.md).

## Cửa sổ

- **Lớp, tư liệu và tệp**, bên trái. Lớp nằm trên cùng đứng đầu danh sách. Bấm để chọn hoặc
  `Shift+Click` để chọn nhiều lớp cùng lúc; khung xem trước, dòng thời gian, bảng thuộc tính và mã
  cùng chọn theo. Con mắt ẩn lớp, `+` thêm chữ, hộp hoặc sequence. Tư liệu là các file trong `public/`:
  tải lên bằng nút hoặc thả vào cửa sổ, rồi thêm ảnh thành lớp hoặc thêm nhạc vào phần âm thanh. Mỗi
  tư liệu có ảnh thu nhỏ: chính bức ảnh, một khung của video, hoặc biểu tượng cho âm thanh, phông chữ
  và dữ liệu. Mục
  Tệp liệt kê các file mã và dữ liệu của composition theo cây thư mục; bấm vào một file để mở lại
  hoặc chuyển sang tab của nó trong khung mã.
- **Xem trước**, ở giữa, hiện đúng những khung hình sẽ được render, đồng bộ phát âm thanh bằng Web
  Audio (kèm nút tắt tiếng và thanh âm lượng tổng ở thanh điều khiển). Bấm hoặc `Shift+Click` để chọn
  một hoặc nhiều lớp, kéo để di chuyển cùng lúc, hoặc kéo góc để đổi kích thước (giữ `Shift` để giữ
  nguyên tỉ lệ rộng/cao). Khi kéo hoặc đổi cỡ, **đường căn thông minh** tự bắt vào tâm khung, mép khung
  và các lớp khác bằng đường 1px màu xanh (giữ `Alt`/`Option` để tạm bỏ bắt dính). Bật **khung vùng
  an toàn** (`G` hoặc nút trên thanh điều khiển) để xem khung hành động 90% và khung chữ 80%. Khi đã
  phóng to, con lăn di chuyển hình; chụm hai ngón (trên màn hình hoặc bàn di chuột) hoặc `ctrl` hay `⌘`
  cùng con lăn để phóng to, thu nhỏ quanh con trỏ; bản thân trang không bao giờ phóng to. Trong lúc
  phóng, khung cuối được kéo giãn; khi dừng tay, trình phát vẽ lại phần đang hiện theo đúng điểm ảnh
  của màn hình, nên chữ, đường kẻ và SVG luôn sắc nét ở mọi mức phóng (tối đa 3840×2160 điểm ảnh mỗi
  lần). Nó cũng vẽ lại khi tỉ lệ điểm ảnh của màn hình đổi (phóng to trình duyệt, chuyển màn hình).
  **Chất lượng xem trước** trên thanh điều khiển (**Đầy đủ**, **1/2**, **1/4**) vẽ hình với ít điểm ảnh
  hơn cho composition nặng (làm mờ, nhiều ảnh, video lồng): trình phát mở lại ở tỉ lệ đó, đúng khung
  đang xem. Chọn, kéo, đổi cỡ và bắt dính vẫn tính theo điểm ảnh gốc của video, nên giá trị ghi vào mã
  luôn chính xác. Render và xuất luôn vẽ đủ kích thước.
- **Dòng thời gian** có một hàng cho mỗi lớp; sequence và âm thanh xếp chung hàng, với sóng âm được
  vẽ trực tiếp trong các đoạn âm thanh. Đoạn ảnh và video (và sequence, theo ảnh đầu tiên bên trong)
  mở đầu bằng ảnh thu nhỏ, rồi một dải mờ của ảnh đó, khi đoạn đủ rộng. Đầu mỗi rãnh có nút **Khóa** (chặn kéo, cắt, di chuyển, tách
  đoạn) và **Tắt rãnh** (tắt tiếng phát xem trước hoặc tạm ẩn lớp trên khung xem mà không sửa mã nguồn).
  Kéo trên thước để tua, bấm đúp thước hoặc bấm `M` để đặt **dấu mốc** có tên và màu (bấm để nhảy tới
  khung đó, bấm đúp để sửa tên/màu hoặc xóa). Chọn một sequence hoặc âm thanh rồi bấm `B` (hoặc nút
  **Cắt đôi**) để tách đoạn tại đầu phát trong một bước hoàn tác. Kéo một sequence hoặc âm thanh để
  dời, kéo mép để cắt; mép tự bắt vào đầu phát, dấu mốc và các đoạn khác (nút nam châm tắt việc đó).
  Lớp có chuyển động bằng `interpolate` hoặc `spring` có một mũi tên: mở ra để thấy mỗi thuộc tính
  chuyển động (`x`, `y`, `alpha`, `scale`...) một hàng, với hình thoi ở mỗi khung hình chính (xem
  [Khung hình chính và gia tốc](#khung-hình-chính-và-gia-tốc)).
- **Thuộc tính** có hàng nút **Căn chỉnh nhanh** (Trái, Giữa ngang, Phải, Trên, Giữa dọc, Dưới — căn
  theo khung hình khi chọn 1 lớp, hoặc theo khung bao chung khi chọn nhiều lớp) cùng các thuộc tính
  của lớp đang chọn. Khi không chọn gì, đây là thuộc tính của chính video: kích thước, số khung, tốc
  độ khung, màu nền.
- **Mã** hiện các file đang mở (`scene.ts`, `data.json`, và các module cục bộ) dưới dạng các tab có
  thể đóng trên thanh đầu khung, kèm tô màu cú pháp, số dòng, tự động ngắt dòng theo cấu trúc object,
  nút **Định dạng mã** (cho `.ts`, `.tsx` và `.json`), nút bật danh sách tệp bên phải và các vấn đề
  `reel check` tìm thấy. File có chỉnh sửa chưa lưu sẽ hiện dấu báo trên tab, và tab đã đóng có thể
  mở lại từ mục **Tệp** hoặc danh sách tệp bên phải. Chỉ có một con trỏ và không có gợi ý mã: khi
  viết nhiều, hãy mở trình soạn mã của bạn bên cạnh. File lưu ở đó được đọc lại ở đây. Đưa con trỏ
  tới dòng của một lớp (lệnh `stage.node(...)`, phần tử JSX, hoặc một dòng đặt tư thế như
  `title.x = ...`) sẽ chọn lớp đó trên khung xem trước, danh sách lớp và dòng thời gian, trong khi
  khung mã vẫn giữ con trỏ để bạn gõ tiếp.

Kéo đường ngăn giữa các khung để đổi kích thước. Studio nhớ kích thước, giao diện (tối hoặc sáng) và
ngôn ngữ (tiếng Anh hoặc tiếng Việt).

Cả hai giao diện đều đơn sắc: mọi góc đều vuông, các khung ngăn bằng đường 1px, nền chấm phía sau hình, một
màu xanh cho thứ đang chọn (khung của lớp, đoạn của nó, đầu phát), và phông chữ đều nét cho mã thời
gian, số khung hình, số trong các ô và mã nguồn.

## Sửa được gì

| Trong mã | Trong studio |
| --- | --- |
| Giá trị viết thẳng: `x: 160` | Sửa tại chỗ. Chú thích và cách trình bày giữ nguyên. |
| Giá trị từ file JSON được import: `text: data.title` | Sửa được, ghi vào file JSON. |
| Giá trị tính ra: `x: SAFE_X`, `w: 1920 - 2 * 160` | Chỉ đọc, kèm lý do. Bấm để tới dòng đó. |
| Thuộc tính do hàm khung hình đặt | Chỉ đọc, hoặc được ghi chú là có chuyển động. |

Trong lúc kéo, chỉ khung xem trước thay đổi. Mã nguồn được ghi một lần, khi bạn thả ra.

## Khung hình chính và gia tốc

Studio đọc các khung hình chính mà hàm khung hình của bạn đã viết: một thuộc tính đặt bằng
`interpolate(frame, [0, 30, 60], [-200, 160, 200], { easing: Easing.out(Easing.cubic) })` có ba khung
hình chính và đường cong Chậm dần, còn một thuộc tính đặt bằng `spring({ frame, fps, delay: 8 })`
(đứng riêng, hoặc qua `interpolate(spring, [0, 1], [a, b])`) có điểm đầu và điểm cuối nơi nó dừng
lại. Khung tính từ đầu video, hoặc từ đầu sequence với tư thế trong `stage.sequence` và với JSX; viết
`frame - 30` thì dời đi 30 khung. Một lệnh đặt tên một lần rồi dùng cho nhiều thuộc tính (`const out =
interpolate(...)`, rồi `title.alpha = out`) là cùng một bộ khung hình chính cho tất cả.

- **Trên dòng thời gian**, mở hàng của lớp bằng mũi tên. Bấm một hình thoi để chọn; kéo để dời (nó
  luôn nằm giữa hai khung bên cạnh và tự bắt vào khung khác, đầu phát và dấu mốc; giữ `Alt` để bỏ).
  Bấm đúp chỗ trống của hàng để thêm khung hình chính tại đó, hoặc bấm đúp hình thoi để tới mã của
  nó. Khi đang chọn một khung, `Alt` cùng mũi tên để dời, `K` thêm khung tại đầu phát và `delete` xóa.
- **Ở bảng thuộc tính**, **Khung** và **Giá trị** của khung đang chọn, cùng **Gia tốc** của lệnh: Đều,
  Nhanh dần, Chậm dần, Nhanh rồi chậm (mỗi kiểu có đường cong: bậc hai, bậc ba, sin, mũ, tròn),
  Bézier (kéo hai tay nắm trên đường cong, hoặc gõ `x1 y1 x2 y2`) và Lò xo (giảm chấn, độ cứng, khối
  lượng). Một kiểu gia tốc áp cho mọi khung hình chính của một lệnh.

Mỗi thay đổi là một chỉnh sửa nhỏ và chính xác trên lệnh, ghi một lần, tự thêm import `Easing`,
`interpolate` hoặc `spring` khi cần, và là một bước hoàn tác. Những gì mã tính ra được giữ nguyên:
khung viết là `durationInFrames - 30` được hiện (hình thoi rỗng) nhưng không kéo được, điểm cuối của
lò xo theo độ cứng của nó, và một interpolate có hơn hai khung chỉ thành lò xo sau khi bỏ các khung ở
giữa. [Studio trực tuyến](#studio-trực-tuyến) cũng ghi chúng vào dự án trong trình duyệt như vậy.

## Prop đầu vào, mẫu và Hỏi AI

Ô phía trên phần mã có bốn thẻ: **Thuộc tính**, **Đầu vào**, **Mẫu** và **Hỏi AI**.

- **Đầu vào** hiện các prop đầu vào của composition: các giá trị trong `props` của
  `defineComposition`, được `setup(stage, props)` đọc. Mỗi prop có ô nhập theo loại của nó: chữ, số
  (thanh trượt khi schema có `min` và `max`), màu, công tắc, lựa chọn, ảnh trong `public/`. Thay đổi
  hiện ngay trong bản xem trước (trình phát chạy lại `setup` với giá trị mới, ở cùng khung hình) và
  không ghi gì; **Lưu làm mặc định** ghi các giá trị vào `props` trong một bước hoàn tác, phần còn lại
  của tệp giữ nguyên. **Về giá trị trong mã** bỏ các thay đổi. `schema` là tùy chọn: prop không có
  schema được hiện theo kiểu giá trị (`"#ff0000"` là màu, `"/poster.jpg"` là ảnh).

  ```ts
  import { color, number, select } from "@js-stack/reel/schema";

  export default defineComposition({
    width: 1920, height: 1080, fps: 30, durationInFrames: 150,
    props: { title: "Xin chào", size: 120, accent: "#5fa1f3", mood: "calm" },
    schema: { size: number({ min: 40, max: 200 }), accent: color({ label: "Màu nhấn" }), mood: select(["calm", "bold"]) },
    setup(stage, props) {
      stage.node({ x: 160, y: 440, w: 1600, text: props.title, fontSize: props.size, color: props.accent });
    },
  });
  ```

  Schema chỉ là các object thường (`{ type: "number", min: 40, max: 200 }`); `@js-stack/reel/schema`
  chỉ giúp tạo chúng và không làm lõi nặng thêm. Component Solid và React nhận props làm props của
  chúng.
- **Mẫu** là các khối dựng sẵn: **Tiêu đề**, **Thanh tên**, **Biểu đồ**, **Tô sáng** (vệt bút quét
  sau một cụm từ) và **Phụ đề**, cùng ba chuyển cảnh (**Mờ về đen**, **Quét**, **Chớp sáng**). Một cú
  nhấp ghi khối vào `setup` của cảnh dưới dạng mã reel bình thường (một `stage.sequence` gồm các node
  chuyển động bằng `interpolate`, `spring` và `Easing`, kèm import cần thiết), bắt đầu tại đầu phát
  (chuyển cảnh thì đặt giữa đầu phát), chọn layer của nó và là một bước hoàn tác. Khung hình chính
  của nó hiện trên timeline như mọi layer khác. Ảnh của mỗi mẫu do reel vẽ từ chính mã của mẫu
  (`pnpm studio:presets`).
- **Hỏi AI** biến yêu cầu của bạn thành prompt chuẩn để viết mã reel ([prompt](ai.md)), kèm mã của
  cảnh đang mở, prop đầu vào và schema của nó, rồi đến yêu cầu. Nút của mỗi trang mở một thẻ mới của
  trang chat AI đó với prompt điền sẵn khi trang nhận prompt qua địa chỉ, nếu không thì prompt được
  chép sẵn để dán; **Chép prompt** chỉ chép. **Dán câu trả lời** mở hộp thoại dự án mới ở thẻ mã:
  dán nguyên câu trả lời, cả tệp hoặc tin nhắn có khối mã. Danh sách trang là một tùy chọn của studio
  (`aiSites` trong `createStudio`), mặc định ChatGPT, Claude, Gemini, Grok, Perplexity và Le Chat.

[Studio trực tuyến](#studio-trực-tuyến) cũng làm được tất cả những việc này, ghi vào dự án trong
trình duyệt.

## Hoàn tác, và file bị sửa ở nơi khác

Hoàn tác và làm lại đi qua từng bước theo thứ tự, cả bước ở các bảng lẫn mã đã lưu.

Studio không bao giờ ghi đè một thay đổi nó chưa thấy. Nếu chương trình khác ghi file sau khi studio
đọc, một hộp thoại sẽ hỏi: áp dụng lại sửa đổi của bạn trên bản mới, dùng file trên đĩa, hay thay
bằng bản của bạn. Chưa chọn thì chưa ghi gì.

## Tạo dự án mới và nhập mã

Bấm nút **Tạo dự án mới** ngay cạnh danh sách chọn video ở thanh trên cùng (hoặc mở `reel studio`
trong một thư mục trống):

- **Từ mẫu**: nhập tên thư mục, chọn mẫu khởi đầu (**Thẻ tiêu đề**, **Chuyển động cơ bản**, hoặc
  **Trống**), độ phân giải (`1920×1080`, `1080×1920`, `1080×1080`, hoặc kích thước chẵn tùy chỉnh),
  tốc độ khung hình (`24`, `30`, `60`), thời lượng (theo giây hoặc số khung), và màu nền. Studio tạo
  `<tên>/scene.ts`, biên dịch, chạy `reel check` và mở ngay.
- **Dán / Nhập mã**: dán mã `@js-stack/reel` (ví dụ câu trả lời của chat AI: cả tệp, hoặc tin nhắn
  có mã trong khối Markdown, khi đó khối chứa composition được lấy ra) hoặc mở tệp `.ts` / `.tsx`. Studio kiểm tra cú pháp, kiểm tra composition và biên dịch
  trước khi tạo thư mục; nếu có lỗi sẽ báo rõ dòng/cột ngay trong hộp thoại.

## Xuất

**Xuất** có một tab cho mỗi loại tệp, kèm tiến độ và nút dừng. File nằm trong `out/` cạnh
composition, trừ khi bạn đặt chỗ khác.

| Tab | Tạo ra | Tùy chọn |
| --- | --- | --- |
| Video | Tệp MP4 (H.264, AAC) | Khung (tất cả hoặc một khoảng), chất lượng, dành cho phim hay cho chữ và đồ họa |
| WebM | Tệp WebM (VP9, Opus) | Khung, chất lượng, nền: giữ trong suốt (khi `background` của composition trong suốt, như `"#00000000"`) hoặc không trong suốt |
| GIF | Ảnh GIF động lặp lại | Khung, chất lượng (số màu), khung mỗi giây, kích thước |
| Khung PNG | Một thư mục, mỗi khung một tệp PNG (`frame-00000.png`, ...) | Khung, kích thước |
| Ảnh | Một khung thành ảnh | Khung, chất lượng (cho `.jpg` và `.webp`) |
| Bảng ảnh | Nhiều khung của video trong một ảnh | Số ảnh |

Chất lượng là **Thấp**, **Vừa**, **Cao** (mặc định; khoảng 8 Mbit/s ở 1080p30) hoặc **Cao nhất**. Trong
[studio trực tuyến](#studio-trực-tuyến), tệp được tải về khi xuất xong. Dòng lệnh cũng xuất được như
vậy: `reel render scene.ts -o out/video.webm` (hoặc `.gif`, hoặc một thư mục cho khung PNG); xem
[Rendering](rendering.md).

## Từ GitHub, và thư viện

**Dự án mới → Từ GitHub** lấy một dự án từ một kho công khai: dán địa chỉ của kho, của một thư mục
trong đó (`https://github.com/<owner>/<repo>/tree/main/my-video`) hoặc của tệp `scene.ts` của nó
(`/blob/...`). Studio chép `scene.ts` (hoặc `scene.tsx`) của thư mục, các tệp mã và JSON khác và các
tệp trong `public/` vào một dự án mới rồi mở nó; `node_modules`, `out`, tệp ẩn và dự án khác trong
thư mục con thì không. Việc này chạy được trong `reel studio` (một thư mục mới) và trong studio trực
tuyến (một dự án trong trình duyệt). Không cần đăng nhập: GitHub cho 60 lần gọi API mỗi giờ khi chưa
đăng nhập, mỗi lần nhập dùng một hoặc hai lần (các tệp lấy từ máy chủ raw, không bị giới hạn này);
khi hết, hộp thoại sẽ báo lúc nào thử lại được.

**Thư viện** ở thanh trên liệt kê các dự án mọi người chia sẻ, từ kho thư viện (mặc định
`vie-stack/reel-gallery`; kho khác bằng `?gallery=owner/repo` trong địa chỉ của studio). Mỗi mục chỉ
là một liên kết tới kho của chính tác giả, kèm tiêu đề, tác giả, một dòng mô tả và ảnh thu nhỏ;
**Mở một bản sao** lấy nó về như trên.

**Chia sẻ lên thư viện** (trong Thư viện) thêm dự án của bạn qua ba bước:

1. Đưa dự án lên một kho công khai của bạn: **Tải dự án** cho thư mục của nó dạng zip có README;
   tạo một kho (**Tạo kho**) rồi đẩy hoặc tải các tệp lên.
2. Mô tả: tiêu đề, tên người dùng GitHub, mô tả ngắn và địa chỉ kho. Ảnh thu nhỏ là khung hình ở
   đầu phát (640×360, tối đa 200 KB; **Dùng khung hình hiện tại** để chụp lại).
3. **Tải tệp của mục** cho `<slug>.json` và `<slug>.jpg`; **Mở trang tải lên** mở trang tải lên của
   thư viện trên GitHub, nơi bạn thả cả hai tệp: GitHub tạo bản fork và mở pull request. Phần kiểm
   tra của thư viện đọc mục, kiểm tra ảnh thu nhỏ, tải kho của bạn và render một khung hình của cảnh
   trước khi ai đó gộp nó. Studio không bao giờ giữ token.

## Studio trực tuyến

Studio cũng chạy như một trang tĩnh, không cần `reel studio` phía sau (`pnpm build:studio:static`
dựng nó). Mọi thứ ở trên đều chạy được ở đó, trên các dự án trình duyệt giữ:

- **Dự án** ở thanh trên liệt kê chúng: mở, đổi tên, tải về dạng zip, xóa. Bắt đầu một dự án từ mẫu,
  từ mã dán vào (câu trả lời của một cuộc trò chuyện AI), từ tệp zip, hoặc từ bản sao của một ví dụ.
  Ở trình duyệt có File System Access API, **Mở thư mục** sửa trực tiếp một thư mục trên máy (trình duyệt sẽ xin quyền);
  trình duyệt khác không hiện nút này. Một dự án gồm `scene.ts`, các tệp JSON và tài nguyên trong
  `public/`, cùng cấu trúc mà `reel studio` đọc, nên tệp zip tải về giải nén thành thư mục cũng mở
  được ở đó.
- Mã được biên dịch ngay trong trang bằng bản WebAssembly của cùng trình đóng gói, tải lần đầu khi
  một dự án cần (khoảng 6 MB, sau đó được lưu đệm). Có thể import `@js-stack/reel` và các đường dẫn
  con, Solid và React, và các tệp của dự án; gói khác là lỗi đóng gói ở đúng dòng đó.
- Mọi chỉnh sửa (kéo, bảng thuộc tính, khung hình chính và gia tốc, cắt, đánh dấu, prop đầu vào,
  mẫu, mã đã lưu) được ghi vào dự án trong trình duyệt, có hoàn tác.
- **Xuất** tạo cùng các tệp ngay trong trang bằng WebCodecs: MP4 (H.264, AAC, hoặc Opus khi trình
  duyệt không có bộ mã hóa AAC), WebM (VP9 có alpha, Opus), GIF, khung PNG (trong một tệp zip), ảnh tĩnh và bảng khung, có tiến độ và nút dừng, rồi tải
  về. Khung hình được vẽ bằng cùng runtime trang như `reel render`.

Những gì vẫn cần máy: báo cáo của `reel check`, mã hóa phần cứng và render `--deterministic`, và
tệp vượt hạn mức lưu trữ của trình duyệt. Trang tự cô lập (một service worker thêm các header
cross-origin isolation mà trình biên dịch cần) và tải lại một lần ở lần đầu. Trình duyệt không có
service worker, luồng WebAssembly hoặc IndexedDB (một số cửa sổ riêng tư) sẽ dùng bản demo chỉ
đọc: các ví dụ chạy được, còn chỉnh sửa chỉ ở trong tab. Xuất video cần WebCodecs (có ở các trình duyệt
máy tính mới); hộp thoại sẽ báo khi thiếu.

## Điện thoại và máy tính bảng

Studio chạy được trên điện thoại hoặc máy tính bảng ngay trong trình duyệt, với cùng dự án và tính năng:

- **Trên điện thoại** (cửa sổ hẹp hơn 600 px) khung xem trước ở trên, rộng hết màn hình, bên dưới là
  thanh phát và một dòng thời gian ngắn. Thanh thẻ ở đáy mở **Lớp**, **Đầu vào**, **Mẫu**, **Hỏi AI**
  và **Mã** trong một tấm trượt lên trên dòng thời gian (vuốt ngang các thẻ của nó để tới bảng thuộc
  tính, tài nguyên và tệp); kéo thanh nắm của nó xuống hoặc chạm vào phía trên nó để đóng. **Xuất** mở hộp
  thoại xuất. **Thêm** ở thanh trên chứa Dự án, Dự án mới, Thư viện, Vấn đề, ngôn ngữ và giao diện.
- **Trên máy tính bảng** (600 đến 1024 px) khung xem trước, thanh phát và dòng thời gian ở bên trái,
  một cột bảng ở bên phải, đổi bằng các thẻ của nó.
- **Cảm ứng:** kéo một lớp bằng một ngón; chụm hai ngón để phóng to khung xem trước hoặc dòng thời
  gian, và di hai ngón để kéo khung nhìn. Khi khung xem trước đã phóng to, một ngón cũng kéo hình (thả
  tay thì hình còn trôi thêm một chút), trừ khi bắt đầu trên lớp đang chọn, lúc đó nó kéo lớp; chạm
  một lần vẫn chọn lớp, chạm hai lần vào chỗ trống thì hình vừa khung. Khi hình vừa khung, một ngón
  vẫn như trước; ngoài khung xem trước, vuốt vẫn cuộn như thường; kéo clip, hai đầu clip và khung hình chính, chúng bám vào
  đầu phát, điểm đánh dấu và các clip khác; vuốt danh sách, bảng và mã để cuộn. Nhấn giữ một lớp (ở
  khung xem trước, bảng lớp hoặc dòng thời gian) mở trình đơn của nó: hiện hoặc ẩn, cắt, xem trong
  mã, xóa, và ở dòng thời gian khóa và tắt tiếng track. Các nút vẫn gọn, và một cú chạm ngay cạnh một nút nhỏ
  (trong vòng 12 px) vẫn nhấn được nó, trừ khi có một nút đang tắt ở gần hơn: chạm vào một nút mờ thì không có gì xảy ra. Một hộp thoại cao hơn màn hình thì cuộn, và các nút của nó luôn hiện.
- Khi bàn phím mở, studio thu lại phía trên nó, nên ô đang gõ vẫn nhìn thấy được.
- Khung xem trước bắt đầu ở chất lượng 1/2 trên điện thoại và máy tính bảng; chọn Đầy đủ ở thanh phát.
- Một bản xuất xong chờ trong hộp thoại xuất: **Chia sẻ** gửi nó sang ứng dụng khác (hoặc ứng dụng
  ảnh) qua bảng chia sẻ của hệ thống, **Lưu vào thiết bị** tải nó về.
- Dự án được giữ trong trình duyệt (điện thoại không có File System Access API).
- **Cài đặt:** studio trực tuyến là một ứng dụng web cài được: *Thêm vào Màn hình chính* (hoặc *Cài
  đặt ứng dụng*) đặt nó lên màn hình chính, nơi nó mở toàn màn hình, và mở được khi không có mạng
  sau lần mở đầu tiên.

## Phím

| Phím | Việc |
| --- | --- |
| `space` | Phát hoặc dừng |
| `←` `→` | Một khung; thêm `shift` là một giây |
| `home` `end` | Khung đầu hoặc cuối |
| `L` | Lặp |
| `ctrl` hoặc `⌘` + `Z` | Hoàn tác; thêm `shift` là làm lại |
| `ctrl` hoặc `⌘` + `S` | Lưu mã |
| `ctrl` hoặc `⌘` + `E` | Xuất |
| `delete` | Xóa khung hình chính đang chọn, hoặc lớp đang chọn |
| `K` | Thêm khung hình chính tại đầu phát vào rãnh của khung đang chọn |
| `+` `-` `F` | Phóng to, thu nhỏ, hoặc vừa khít dòng thời gian |
| `S` | Bắt dính |
| `B` / `ctrl` hoặc `⌘` + `B` | Cắt đôi phân đoạn hoặc âm thanh đang chọn tại đầu phát |
| `M` | Thêm hoặc xóa dấu mốc tại đầu phát |
| `G` | Bật tắt khung vùng an toàn |
| `Shift+Click` | Chọn nhiều lớp trên khung xem trước hoặc danh sách Lớp |
| `Shift` + kéo góc | Đổi cỡ giữ nguyên tỉ lệ rộng/cao |
| `Alt` + kéo | Tạm bỏ bắt dính trên khung xem hoặc dòng thời gian |
| `tab` | Khung kế tiếp; thêm `shift` là khung trước |
| Mũi tên, ở khung xem trước | Dời lớp 1 px; thêm `shift` là 10 px |
| `alt` + `←` `→`, ở dòng thời gian | Dời đoạn một khung; thêm `shift` là cắt cuối đoạn. Khi đang chọn một khung hình chính: dời nó một khung (`shift`: một giây) |
| `esc` | Bỏ chọn |

Khi đang gõ mã, `tab` thụt dòng. Bấm `esc` trước để rời phần chữ.

## Giới hạn

- Âm thanh xem trước dùng Web Audio API của trình duyệt; hãy bấm Phát một lần để trình duyệt mở khóa phát âm thanh.
- Cần trình duyệt có WebGL.
- Studio chỉ trả lời máy này: yêu cầu từ trang web khác hoặc dưới tên máy khác nhận lỗi 403. Mở nó ở
  `localhost` hoặc `127.0.0.1`.
