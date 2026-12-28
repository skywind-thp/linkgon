# LinkGo — Công cụ rút gọn đường dẫn

LinkGo là ứng dụng web rút gọn đường dẫn (URL shortener) hiện đại, nhanh, **không cần đăng nhập** và **lưu trữ trọn đời**:

- **Rút gọn link tức thì & hàng loạt**: Dán 1 đường dẫn hoặc nhiều đường dẫn (tối đa 20 link/lần), tự động tạo mã ngắn 6–7 ký tự mà không cần tài khoản.
- **Tùy chỉnh bí danh (custom alias)**: Tự đặt tên đường dẫn ngắn (3–40 ký tự) kèm kiểm tra trùng lặp trực tiếp khi gõ.
- **Lưu trữ trọn đời**: Mọi đường dẫn rút gọn không bao giờ hết hạn và không thể xóa cứng (`DELETE` trả `403`); chủ sở hữu có thể tạm dừng/kích hoạt lại hoặc chỉnh sửa URL đích.
- **Bảo vệ bằng mật khẩu (tùy chọn)**: Băm mật khẩu bằng `scrypt` kèm salt ngẫu nhiên trên máy chủ.
- **Nhãn / nhóm & Sắp xếp**: Gắn tối đa 5 nhãn, lọc theo nhãn/trạng thái và sắp xếp (mới nhất, nhiều lượt nhấn, nhấn gần đây, cũ nhất).
- **Chuyển hướng thật & lọc bot**: `/:code` hoặc `/r/:code` chuyển hướng `302`, tự động bỏ qua bot/crawler xem trước (Zalo, Facebook, Telegram, Discord...) khi đếm lượt nhấn.
- **Thống kê chi tiết**: Biểu đồ 7/30 ngày (`dailyClicks`) và top nguồn truy cập (`referrerCounts` giới hạn 40 key + `"Khác"` để bảo vệ giới hạn 1 MB của Firestore).
- **Mã QR PNG & SVG**: Tải ảnh PNG hoặc vector SVG sắc nét ngay trong giao diện.
- **Sao lưu, khôi phục & PWA**: Mã khôi phục đồng bộ danh sách link giữa các trình duyệt/thiết bị, xuất **CSV/JSON**, nhập lại từ **JSON**, giao diện **Sáng/Tối** và hỗ trợ cài đặt PWA.

## Cài đặt, kiểm thử & chạy cục bộ

```bash
bun install
bun run test
bun run check
bun run build
bun run start
```

Mặc định máy chủ chạy tại `http://localhost:8080`.
