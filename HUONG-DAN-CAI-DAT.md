# Cài IELTS WorkOut trên máy mới

Repo gồm code và toàn bộ bài học. Không có lịch sử luyện tập, audio hay token.

## 1. Cài Git và Node.js

Cài Git (https://git-scm.com) và Node.js bản 22.13 trở lên (https://nodejs.org, chọn bản LTS). Kiểm tra bằng:

```bash
git --version
node -v
```

## 2. Clone repo

Thay `<URL-repo>` bằng địa chỉ trong nút Code trên trang GitHub của repo:

```bash
git clone git@github.com:lytuan99/ielts-work-out.git IeltsWorkOut
cd IeltsWorkOut
```

Nếu repo là private, máy mới cần đăng nhập tài khoản GitHub có quyền xem repo.
App không dùng thư viện ngoài nên **không cần chạy `npm install`**.

## 3. Tải audio

```bash
npm run audio
```

Lệnh này tải 240 file, khoảng 2,4 GB, vào `data/audio`. Nếu bị ngắt giữa chừng thì chạy lại, file đã có sẽ được bỏ qua.
Có thể bỏ qua bước này: app sẽ phát audio trực tiếp từ study4 khi có mạng.

## 4. Chạy app

```bash
npm start
```

Mở http://localhost:4300. Giữ cửa sổ Terminal mở trong lúc dùng, nhấn Ctrl + C để tắt.

## 5. Tính năng AI (không bắt buộc)

Dịch giải thích sang tiếng Anh và chấm Summary cần Claude Code. Cài Claude Code trên máy mới rồi chạy `claude` để đăng nhập.
Không có Claude Code thì các phần khác vẫn dùng được.

## Cập nhật code về sau

```bash
git pull
```

Lịch sử luyện tập (`data/ieltsworkout.db`), audio và `config.json` không nằm trong git, nên `git pull` không ghi đè chúng.

## Lưu ý

- Mỗi máy có lịch sử luyện tập riêng, không đồng bộ với nhau.
- Nếu tải audio bị lỗi, mạng công ty có thể đang chặn study4.com. Thử mạng khác, hoặc chép thư mục `data/audio` từ máy cũ qua USB.
