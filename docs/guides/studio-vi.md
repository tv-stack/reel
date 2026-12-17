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

- **Lớp, tư liệu và tệp**, bên trái. Lớp nằm trên cùng đứng đầu danh sách. Bấm để chọn; khung xem trước,
  dòng thời gian, bảng thuộc tính và mã cùng chọn theo. Con mắt ẩn lớp, `+` thêm chữ, hộp hoặc
  sequence. Tư liệu là các file trong `public/`: tải lên bằng nút hoặc thả vào cửa sổ, rồi thêm ảnh
  thành lớp hoặc thêm nhạc vào phần âm thanh. Mục Tệp liệt kê các file mã và dữ liệu của composition
  theo cây thư mục; bấm vào một file để mở lại hoặc chuyển sang tab của nó trong khung mã.
- **Xem trước**, ở giữa, hiện đúng những khung hình sẽ được render. Kéo một lớp để di chuyển;
  giữ `shift` để đi theo một trục. Khi đã phóng to, con lăn di chuyển hình; chụm hai ngón hoặc
  `ctrl` cùng con lăn để phóng to, thu nhỏ.
- **Dòng thời gian** có một hàng cho mỗi lớp; sequence và âm thanh xếp chung hàng. Kéo trên thước
  để tua. Kéo một sequence hoặc âm thanh để dời, kéo mép để cắt. Mép tự bắt vào đầu phát và các
  đoạn khác; nút nam châm tắt việc đó.
- **Thuộc tính** của lớp đang chọn. Khi không chọn gì, đây là thuộc tính của chính video: kích
  thước, số khung, tốc độ khung, màu nền.
- **Mã** hiện các file đang mở (`scene.ts`, `data.json`, và các module cục bộ) dưới dạng các tab có
  thể đóng trên thanh đầu khung, kèm tô màu cú pháp, số dòng, tự động ngắt dòng theo cấu trúc object,
  nút **Định dạng mã** (cho `.ts`, `.tsx` và `.json`), nút bật danh sách tệp bên phải và các vấn đề
  `reel check` tìm thấy. File có chỉnh sửa chưa lưu sẽ hiện dấu báo trên tab, và tab đã đóng có thể
  mở lại từ mục **Tệp** hoặc danh sách tệp bên phải. Chỉ có một con trỏ và không có gợi ý mã: khi
  viết nhiều, hãy mở trình soạn mã của bạn bên cạnh. File lưu ở đó được đọc lại ở đây.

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
- **Dán / Nhập mã**: dán mã `@js-stack/reel` (ví dụ mã do AI tạo; khung mã Markdown bọc ngoài được
  tự động bỏ) hoặc mở tệp `.ts` / `.tsx`. Studio kiểm tra cú pháp, kiểm tra composition và biên dịch
  trước khi tạo thư mục; nếu có lỗi sẽ báo rõ dòng/cột ngay trong hộp thoại.

## Xuất

**Xuất** tạo MP4 (cả video hoặc một đoạn), một ảnh tĩnh hoặc một tấm tổng hợp nhiều khung, có tiến độ
và nút dừng. File nằm trong `out/` cạnh composition, trừ khi bạn đặt chỗ khác.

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
| `delete` | Xóa lớp đang chọn |
| `+` `-` `F` | Phóng to, thu nhỏ, hoặc vừa khít dòng thời gian |
| `S` | Bắt dính |
| `tab` | Khung kế tiếp; thêm `shift` là khung trước |
| Mũi tên, ở khung xem trước | Dời lớp 1 px; thêm `shift` là 10 px |
| `alt` + `←` `→`, ở dòng thời gian | Dời đoạn một khung; thêm `shift` là cắt cuối đoạn |
| `esc` | Bỏ chọn |

Khi đang gõ mã, `tab` thụt dòng. Bấm `esc` trước để rời phần chữ.

## Giới hạn

- Khung xem trước không phát tiếng. Xuất một đoạn để nghe.
- Cần trình duyệt có WebGL.
- Studio chỉ trả lời máy này: yêu cầu từ trang web khác hoặc dưới tên máy khác nhận lỗi 403. Mở nó ở
  `localhost` hoặc `127.0.0.1`.
