const mysql = require('mysql2/promise');
require('dotenv').config();

async function clearData() {
    try {
        const db = await mysql.createPool({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
        });

        console.log(" Đang tiến hành xóa sạch dữ liệu hệ thống...");

        // Tắt khóa ngoại, xóa sạch 4 bảng (Đã bổ sung bảng messages), bật lại khóa ngoại
        await db.query("SET FOREIGN_KEY_CHECKS = 0");
        await db.query("TRUNCATE TABLE roommate_profiles");
        await db.query("TRUNCATE TABLE rooms");
        await db.query("TRUNCATE TABLE users");
        await db.query("TRUNCATE TABLE messages"); // 🛠 ĐÃ THÊM: Quét sạch tin nhắn cũ
        await db.query("SET FOREIGN_KEY_CHECKS = 1");

        console.log(" Đã xóa sạch toàn bộ dữ liệu! Toàn bộ bảng đã quay về trạng thái trống.");
        process.exit();
    } catch (error) {
        console.error(" Thất bại khi xóa dữ liệu:", error);
        process.exit(1);
    }
}

clearData();