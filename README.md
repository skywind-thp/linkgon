# LinkGọn — Công cụ rút gọn đường dẫn

LinkGọn là ứng dụng web rút gọn đường dẫn (URL shortener) hiện đại, nhanh và dễ quản lý:

- **Rút gọn link tức thì**: Dán đường dẫn gốc (`http://` hoặc `https://`), tự động tạo mã ngắn 6–7 ký tự.
- **Tùy chỉnh bí danh (custom alias)**: Tự đặt tên đường dẫn ngắn (3–40 ký tự) kèm kiểm tra trùng lặp trực tiếp khi gõ.
- **Chuyển hướng thật (HTTP 302)**: Mọi đường dẫn `/:code` hoặc `/r/:code` đều chuyển hướng trực tiếp về trang đích và tự động tăng bộ đếm lượt nhấn.
- **Mã QR độ nét cao**: Tạo và tải ảnh PNG mã QR ngay trong giao diện cho từng đường dẫn.
- **Quản lý & thống kê**: Đăng nhập bằng Google để lưu trữ, tìm kiếm, lọc trạng thái (hoạt động / tạm dừng), chỉnh sửa tiêu đề/đích đến hoặc xóa đường dẫn.

## Cài đặt & chạy cục bộ

```bash
bun install
bun run build
bun run start
```

Mặc định máy chủ chạy tại `http://localhost:8080`.

## Biến môi trường & cấu hình

- `PORT`: Cổng chạy máy chủ (mặc định `8080`).
- `firebase-applet-config.json`: Cấu hình kết nối Firebase Web App và cơ sở dữ liệu Firestore (`linkgon-db`).
- `firestore.rules`: Quy tắc bảo mật Firestore (đã kiểm toán độc lập đạt 4/5).

## Kiểm tra kiểu & build

```bash
bun run check
bun run build
```
