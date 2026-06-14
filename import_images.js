const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

async function distributeImages() {
    // 1. Khai báo đường dẫn
    // Đường dẫn gốc chứa 200 ảnh của em (Dùng dấu gạch chéo ngược / cho an toàn trong Node.js)
    const sourceDir = 'F:/CNTT K21C/DATN/Ảnh phòng trọ'; 
    // Thư mục chứa ảnh của Backend (nó sẽ tự động tạo nếu chưa có)
    const destDir = path.join(__dirname, 'uploads'); 

    if (!fs.existsSync(destDir)){
        fs.mkdirSync(destDir, { recursive: true });
    }

    // 2. Kết nối Database
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME
    });

    // 3. Lấy danh sách ID của 93 phòng
    const [rooms] = await connection.execute('SELECT room_id FROM rooms');
    const roomIds = rooms.map(r => r.room_id);

    // 4. Quét toàn bộ ảnh trong ổ F
    let allImages = [];
    try {
        // Đọc folder, chỉ lấy những file có đuôi ảnh (Dù Windows ẩn đuôi file, Nodejs vẫn đọc được)
        allImages = fs.readdirSync(sourceDir).filter(file => file.endsWith('.jpg') || file.endsWith('.jpeg') || file.endsWith('.png'));
    } catch (err) {
        console.error("Lỗi: Không đọc được đường dẫn ổ F! Kiểm tra lại tên thư mục nhé.", err);
        process.exit();
    }

    if(allImages.length === 0) {
        console.log("Folder rỗng hoặc không có ảnh jpg/png!");
        process.exit();
    }

    console.log(`Đã tìm thấy ${allImages.length} ảnh trong ổ F. Bắt đầu rải ảnh...`);

    // 5. Rải ảnh ngẫu nhiên (Mỗi phòng 2 ảnh)
    for (let i = 0; i < roomIds.length; i++) {
        const roomId = roomIds[i];

        // Lấy random 2 ảnh bất kỳ từ mảng allImages
        const img1 = allImages[Math.floor(Math.random() * allImages.length)];
        const img2 = allImages[Math.floor(Math.random() * allImages.length)];

        // Tiến hành Copy file từ ổ F ném thẳng vào thư mục backend/uploads
        fs.copyFileSync(path.join(sourceDir, img1), path.join(destDir, img1));
        fs.copyFileSync(path.join(sourceDir, img2), path.join(destDir, img2));

        // Đường dẫn tương đối để lưu vào CSDL (Flutter mới đọc được)
        const imagePath = `/uploads/${img1},/uploads/${img2}`;

        // Update vào DB
        await connection.execute('UPDATE rooms SET image = ? WHERE room_id = ?', [imagePath, roomId]);
        console.log(`✅ Phòng [${roomId}] đã nhận ảnh: ${img1} và ${img2}`);
    }

    console.log("🎉 HOÀN TẤT! Toàn bộ 93 phòng đã có ảnh xịn xò.");
    process.exit();
}

distributeImages();