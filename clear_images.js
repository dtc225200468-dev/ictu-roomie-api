const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

async function clearImages() {
    console.log("Bắt đầu dọn dẹp dữ liệu ảnh...");

    // 1. Kết nối Database
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME
    });

    try {
        // 2. Xóa dữ liệu đường dẫn ảnh trong CSDL
        await connection.execute('UPDATE rooms SET image = NULL');
        console.log("✅ Đã xóa toàn bộ đường dẫn ảnh trong CSDL.");

        // 3. Xóa file vật lý trong thư mục uploads
        const destDir = path.join(__dirname, 'uploads');
        
        if (fs.existsSync(destDir)) {
            // Đọc tất cả các file trong thư mục
            const files = fs.readdirSync(destDir);
            let deletedCount = 0;

            for (const file of files) {
                // Đảm bảo chỉ xóa file, không xóa nhầm thư mục con (nếu có)
                const filePath = path.join(destDir, file);
                const stat = fs.statSync(filePath);
                
                if (stat.isFile()) {
                    fs.unlinkSync(filePath); // Lệnh xóa file
                    deletedCount++;
                }
            }
            console.log(`✅ Đã xóa ${deletedCount} file ảnh trong thư mục backend/uploads.`);
        } else {
            console.log("⚠️ Thư mục uploads không tồn tại, bỏ qua bước xóa file.");
        }

        console.log("🧹 DỌN DẸP HOÀN TẤT! Hệ thống đã trở về trạng thái nguyên bản.");

    } catch (error) {
        console.error("❌ Có lỗi xảy ra trong quá trình dọn dẹp:", error);
    } finally {
        // Đóng kết nối CSDL
        await connection.end();
        process.exit();
    }
}

clearImages();