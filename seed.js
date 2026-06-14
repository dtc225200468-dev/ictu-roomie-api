const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
require('dotenv').config();

async function seed() {
    try {
        const db = await mysql.createPool({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            charset: 'utf8mb4'
        });

        console.log(" Đang tạo mật khẩu chung '123456' cho toàn bộ user...");
        const hashedPassword = await bcrypt.hash('123456', 10);

        const ictuMajors = [
            'Công nghệ thông tin', 'Kỹ thuật phần mềm', 'An toàn thông tin', 
            'Khoa học máy tính', 'Truyền thông đa phương tiện', 'Quản trị kinh doanh', 
            'Thương mại điện tử', 'Kỹ thuật điện tử', 'Ngôn ngữ Anh'
        ];

        console.log(" Đang tạo 12 Chủ trọ...");
        let landlordIds = [];
        for (let i = 1; i <= 12; i++) {
            const birthYear = Math.floor(Math.random() * 15) + 1970; 
            const [result] = await db.query(
                "INSERT INTO users (full_name, email, password, phone, gender, role, birth_year, major) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [`Chủ Trọ ${i}`, `chutro${i}@gmail.com`, hashedPassword, `09000000${i.toString().padStart(2, '0')}`, 'Nam', 'landlord', birthYear.toString(), '']
            );
            landlordIds.push(result.insertId);
        }

        console.log(" Đang tạo 88 Sinh viên...");
        let studentIds = [];
        for (let i = 1; i <= 88; i++) {
            const birthYear = Math.floor(Math.random() * 5) + 2002; 
            const randomMajor = ictuMajors[Math.floor(Math.random() * ictuMajors.length)];
            const gender = i % 2 === 0 ? 'Nữ' : 'Nam';

            const [result] = await db.query(
                "INSERT INTO users (full_name, email, password, phone, gender, role, birth_year, major) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [`Sinh Viên ${i}`, `sinhvien${i}@gmail.com`, hashedPassword, `08000000${i.toString().padStart(2, '0')}`, gender, 'student', birthYear.toString(), randomMajor]
            );
            studentIds.push(result.insertId);
        }

        // 🛠 ĐÃ SỬA: BỔ SUNG CỘT IMAGE VÀ CHUỖI ẢNH MẪU
        console.log(" Đang tạo khoảng 100 Phòng trọ (Đã bù thêm Cột Ảnh)...");
        let roomData = []; 
        
        // Tạo 1 chuỗi ảnh giả (nếu máy chủ em chưa có file này, app sẽ tự lấy icon gãy, nhưng logic code không bị lỗi)
        const dummyImages = '/uploads/demo1.jpg,/uploads/demo2.jpg,/uploads/demo3.jpg';

        for (let lid of landlordIds) {
            let numRooms = Math.floor(Math.random() * 6) + 5; 
            for (let r = 1; r <= numRooms; r++) {
                const hasAC = Math.random() > 0.5 ? 1 : 0;
                const hasHeater = Math.random() > 0.5 ? 1 : 0;
                const hasFridge = Math.random() > 0.5 ? 1 : 0;
                const hasKitchen = Math.random() > 0.5 ? 1 : 0;

                const [roomResult] = await db.query(
                    `INSERT INTO rooms (title, price, area, address, description, distance, curfew, live_with_owner, allow_pets, air_conditioner, water_heater, refrigerator, kitchen, image, landlord_id, status)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available')`,
                    [
                        `Phòng trọ đẹp số ${r} - Gần ICTU`,
                        (Math.floor(Math.random() * 20) + 10) * 100000, 
                        Math.floor(Math.random() * 20) + 15, 
                        `Ngõ ${Math.floor(Math.random() * 100) + 1} Đường Z115, Tân Thịnh, Thái Nguyên`,
                        `Phòng khép kín sạch sẽ, an ninh tốt. Cơ sở vật chất cơ bản đầy đủ, điện nước giá dân, chủ nhà thoải mái vui vẻ.`,
                        (Math.random() * 5).toFixed(1), 
                        Math.random() > 0.5 ? 'Tự do' : '23:00', 
                        Math.random() > 0.5 ? 'Có' : 'Không',
                        Math.random() > 0.5 ? 'Có' : 'Không',
                        hasAC,       
                        hasHeater,   
                        hasFridge,   
                        hasKitchen,  
                        dummyImages, // Cột image được truyền vào đây
                        lid
                    ]
                );
                roomData.push({ roomId: roomResult.insertId, landlordId: lid });
            }
        }

        console.log(" Đang tạo Hồ sơ ghép phòng ngẫu nhiên cho Sinh viên...");
        const sleepHabits = ['Ngủ sớm (Tránh ồn ào)', 'Thức khuya (Cú đêm)', 'Linh hoạt'];
        const studySchedules = ['Lịch học Sáng', 'Lịch học Chiều', 'Lịch học Tối', 'Không cố định'];
        const cookingHabits = ['Tự nấu ăn', 'Hay mua ngoài'];
        const petHabits = ['Có', 'Không'];

        for (let sid of studentIds) {
            const randomSleep = sleepHabits[Math.floor(Math.random() * sleepHabits.length)];
            const randomStudy = studySchedules[Math.floor(Math.random() * studySchedules.length)];
            const randomCooking = cookingHabits[Math.floor(Math.random() * cookingHabits.length)];
            const randomPet = petHabits[Math.floor(Math.random() * petHabits.length)];
            
            const smokingValue = Math.random() > 0.8 ? 1 : 0; 
            const preferredPeopleValue = Math.floor(Math.random() * 3) + 1;

            await db.query(
                `INSERT INTO roommate_profiles 
                (user_id, budget, preferred_gender, preferred_people, cleanliness_level, smoking, pet, sleep_habit, study_schedule, cooking, matching_status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    sid,
                    (Math.floor(Math.random() * 15) + 10) * 100000, 
                    Math.random() > 0.5 ? 'Không quan trọng' : 'Nam',
                    preferredPeopleValue,
                    Math.floor(Math.random() * 5) + 1, 
                    smokingValue,
                    randomPet, 
                    randomSleep, 
                    randomStudy, 
                    randomCooking, 
                    Math.random() > 0.8 ? 'Ở một mình' : 'Đang tìm ghép'
                ]
            );
        }

        console.log(" Đang tạo 10 Báo cáo vi phạm mẫu cho Admin...");
        const reportReasons = [
            'Phòng thực tế không giống trong ảnh, cũ và bẩn.',
            'Chủ trọ thu thêm phí rác và wifi cao vô lý (200k/tháng).',
            'Phòng bị dột khi trời mưa, gọi chủ nhà không sửa.',
            'Lừa đảo! Đòi cọc tiền trước khi xem phòng.',
            'An ninh kém, khu trọ thường xuyên mất trộm đồ.',
            'Chủ trọ có thái độ bất lịch sự, hay chửi mắng sinh viên.'
        ];

        for (let i = 0; i < 10; i++) {
            const randomStudentId = studentIds[Math.floor(Math.random() * studentIds.length)];
            const randomRoom = roomData[Math.floor(Math.random() * roomData.length)];
            const randomReason = reportReasons[Math.floor(Math.random() * reportReasons.length)];

            await db.query(
                `INSERT INTO reports (reporter_id, reported_user_id, reported_room_id, reason) 
                 VALUES (?, ?, ?, ?)`,
                [randomStudentId, randomRoom.landlordId, randomRoom.roomId, randomReason]
            );
        }

        console.log("Tạo toàn bộ dữ liệu thành công! Mảnh ghép CỘT ẢNH cuối cùng đã hoàn tất.");
        process.exit();
    } catch (error) {
        console.error("❌ Có lỗi xảy ra:", error);
        process.exit(1);
    }
}

seed();