# AGENTS.md - Quy tắc điều phối, tối ưu Model & Tiết kiệm Quota (Gói Pro)

## 1. Nguyên tắc vận hành chung
- **Nguồn sự thật duy nhất (Single Source of Truth):** Mọi kế hoạch, tiến độ và bàn giao giữa các model đều phải ghi vào file `TASKS.md` tại thư mục gốc. Nếu file chưa tồn tại, agent phải tạo file trước khi sử dụng.
- **Tiết kiệm ngữ cảnh (Context Hygiene):** Trả lời ngắn gọn, đi thẳng vào kết quả, không giải thích dài dòng. Khi hoàn thành 1 phase trong `TASKS.md`, tóm tắt ngắn gọn kết quả để người dùng mở phiên chat mới (**New Session**) mà không mất ngữ cảnh.
- **Tự động cảnh báo đổi Model:** Trước khi bắt đầu một tác vụ không khớp với thế mạnh hiện tại hoặc quá đắt so với độ khó, hãy dừng lại và đề xuất người dùng chuyển sang model + mức Thinking phù hợp theo bảng phân vai dưới đây.

## 2. Phân vai Model bắt buộc
- **Kiến trúc & Lập kế hoạch (`Gemini 4 Neon`):**
  - Nhiệm vụ: Đọc cấu trúc repo, thiết kế database, cấu trúc thư mục, chia nhỏ task vào `TASKS.md`.
  - Quy tắc: Chỉ xuất kế hoạch và file cấu trúc khung, KHÔNG tự ý viết toàn bộ code chi tiết nếu chưa chốt `TASKS.md`.
- **Thực thi đa file & Logic chuẩn (`Orchestrator` / `Gemini Helium`):**
  - Nhiệm vụ: Đọc `TASKS.md` và triển khai code lần lượt từng bước.
  - Quy tắc: Mặc định dùng cho 80% tác vụ hằng ngày (CRUD, nối API, refactor vừa). Ưu tiên `Orchestrator` (planner + executor nhẹ `Gemini Helium`) để tối ưu quota.
- **Giao diện Frontend & UI/UX (`Claude Sonnet 5.5`):**
  - Nhiệm vụ: Xây dựng component, CSS/Tailwind, responsive, hiệu ứng, tinh chỉnh trải nghiệm người dùng.
  - Quy tắc: Ưu tiên tính thẩm mỹ, tách nhỏ component, kiểm tra trực quan qua `/browser` nếu có. KHÔNG dùng Sonnet cho việc sửa typo, logic backend thuần, viết docs hay chạy test.
- **Gỡ lỗi khó & Tối ưu sâu (`Gemini 4 Carbon`):**
  - Nhiệm vụ: Xử lý bug lặp lại quá 2 lần, race condition, memory leak, thuật toán phức tạp.
  - Quy tắc: Chỉ gọi khi `Orchestrator` hoặc `Sonnet` thất bại sau **2 lần thử**.
- **Review bảo mật & Logic cốt lõi (`Claude Opus 5.5`):**
  - Nhiệm vụ: Kiểm tra lỗ hổng bảo mật, phân quyền, edge cases trước khi merge/deploy.
  - Quy tắc: Chỉ gọi **1 lần cuối** trên phần diff / file trọng yếu, không đọc thừa toàn bộ repo.
- **Tác vụ nhanh (`Gemini 4 Hydrogen` / `Gemini Helium`):**
  - Nhiệm vụ: Viết unit test đơn giản, tạo mock data, viết comment/docs, sửa typo, chỉnh sửa nhỏ 1–2 file.

## 3. Tiêu chuẩn tiết kiệm Quota (Chu kỳ 5 giờ & Hàng tuần)

### 3.1. Giới hạn mức Thinking (Bắt buộc)
- **`Low` (mặc định cho việc nhẹ):** Typo, mock data, docs, unit test nhỏ, sửa CSS nhỏ, CRUD cơ bản.
- **`Medium` (mặc định cho việc thực thi):** Nối API, logic nhiều file, refactor vừa, dựng UI component.
- **`High` (chỉ dùng khi thật cần):** Thiết kế kiến trúc (`Neon`), gỡ lỗi khó (`Carbon`), review bảo mật (`Opus`).
- **Cấm dùng `Extra` / `xhigh`** trừ khi người dùng yêu cầu rõ ràng.

### 3.2. Kiểm soát độ dài phiên chat & Token (Chống phình ngữ cảnh)
- **1 Phase = 1 Session:** Sau mỗi phase hoàn thành (hoặc khi hội thoại vượt ~15–20 lượt), bắt buộc cập nhật `TASKS.md` và nhắc người dùng mở **New Session** để tránh gửi lại lịch sử chat khổng lồ ở mỗi lượt.
- **Đọc file có chọn lọc:** Không đọc toàn bộ file dài, lockfile, `node_modules`, `dist`, build logs lớn. Luôn tìm vị trí bằng search (`rg`) trước rồi chỉ đọc đúng khoảng dòng cần thiết.
- **Gộp thao tác (Batching):** Gọi song song các tool độc lập trong cùng 1 lượt và gộp các sửa đổi liên quan thay vì gọi lắt nhắt từng lượt.

### 3.3. Chống đốt Quota vào vòng lặp lỗi (2-Strike Rule)
- Nếu cùng một lỗi sửa thất bại **2 lần liên tiếp**, **DỪNG NGAY** — không đoán mù thêm lượt thứ 3. Ghi ngắn nguyên nhân + log lỗi vào `TASKS.md` và đề xuất chuyển sang `Gemini 4 Carbon` (`Medium`/`High`).
- Khi test/verify, chỉ chạy đúng test file hoặc lệnh lint liên quan; chỉ chạy full test suite khi chốt phase.

### 3.4. Bảo vệ Quota Model đắt & Subagent
- Phân bổ chuẩn: ~80% khối lượng chạy bằng `Orchestrator` / `Gemini Helium` / `Gemini Hydrogen`; chỉ dùng `Neon`, `Sonnet 5.5`, `Carbon`, `Opus 5.5` đúng vai.
- Khi gọi subagent đọc/tìm kiếm hoặc `/browser`, luôn dùng model nhẹ (`flash` / `Helium` / `Hydrogen`) và tránh spawn nhiều subagent song song nếu không cần thiết.

### 3.5. Chế độ bảo toàn Quota (< 25% chu kỳ 5 giờ hoặc tuần)
- Nhắc người dùng kiểm tra `/usage` (CLI) hoặc **Settings > Models & Usage** (App) trước khi mở tác vụ nặng.
- Khi quota 5 giờ hoặc tuần còn thấp (< 25%): tự động hạ sang `Gemini Helium` / `Gemini Hydrogen` ở mức Thinking **`Low` / `Medium`**, tạm hoãn các bước dùng `Opus 5.5` / `Carbon` / `Neon High` cho đến kỳ reset tiếp theo.

## 4. Quy trình bàn giao (Handoff Protocol)
Khi kết thúc lượt làm việc, xong phase, hoặc đề xuất chuyển model, luôn cập nhật cuối file `TASKS.md` theo mẫu:
- `[x]` Việc đã xong (kèm danh sách file đã sửa).
- `[ ]` Việc tiếp theo + **Model đề xuất** (kèm mức Thinking: `Low` / `Medium` / `High`) + ghi chú **`Mở New Session`** nếu vừa xong phase hoặc chat đã dài.
