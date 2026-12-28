# LinkGo — Công cụ rút gọn đường dẫn

LinkGo là ứng dụng web rút gọn đường dẫn (URL shortener) hiện đại, nhanh và **không cần đăng nhập**:

- **Rút gọn link tức thì**: Dán đường dẫn gốc (`http://` hoặc `https://`), tự động tạo mã ngắn 6–7 ký tự mà không cần tạo tài khoản.
- **Tùy chỉnh bí danh (custom alias)**: Tự đặt tên đường dẫn ngắn (3–40 ký tự) kèm kiểm tra trùng lặp trực tiếp khi gõ.
- **Chuyển hướng thật (HTTP 302)**: Mọi đường dẫn `/:code` hoặc `/r/:code` đều chuyển hướng trực tiếp về trang đích và tự động tăng bộ đếm lượt nhấn.
- **Mã QR độ nét cao**: Tạo và tải ảnh PNG mã QR ngay trong giao diện cho từng đường dẫn.
- **Lưu trữ trọn đời**: Mọi đường dẫn rút gọn đều không bao giờ hết hạn và không thể xóa vĩnh viễn (chủ sở hữu có thể tạm dừng/kích hoạt lại hoặc chỉnh sửa đích đến khi cần).
- **Quản lý & thống kê theo trình duyệt**: Lưu trữ, tìm kiếm, lọc trạng thái (hoạt động / tạm dừng), chỉnh sửa tiêu đề/đích đến ngay trên trình duyệt.

## Cài đặt & chạy cục bộ

```bash
bun install
bun run build
bun run start
```

Mặc định máy chủ chạy tại `http://localhost:8080`.

## Biến môi trường & cấu hình

- `PORT`: Cổng chạy máy chủ (mặc định `8080`).
- `firebase-applet-config.json`: Cấu hình kết nối cơ sở dữ liệu Firestore (`linkgon-db`).
- `firestore.rules`: Quy tắc bảo mật Firestore (mọi thao tác tạo/sửa/xóa/chuyển hướng đều đi qua máy chủ Node.js).

## Kiểm tra kiểu & build

```bash
bun run check
bun run build
```
