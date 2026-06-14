const express = require('express');
const cors = require('cors');
const mysql = require('mysql2');
require('dotenv').config();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// ==========================================
// 1. KHỞI TẠO HỆ THỐNG & CẤU HÌNH CƠ BẢN
// ==========================================
const app = express();
app.use(cors());
app.use(express.json()); 
app.use(express.urlencoded({ extended: true })); 
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Cấu hình AI
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
console.log(" Chìa khóa AI đang dùng:", process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.substring(0, 10) + "..." : "CHƯA TÌM THẤY KHÓA!");

// Cấu hình Multer (Upload ảnh)
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(__dirname, 'uploads/')),
    filename: (req, file, cb) => {
        const safeExt = path.extname(file.originalname).replace(/\s/g, '');
        cb(null, Date.now() + '-' + Math.round(Math.random() * 1E9) + safeExt);
    }
});
const upload = multer({ storage: storage });

const db = mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4'
});

db.getConnection((err, connection) => {
    if (err) console.error(' Lỗi kết nối MySQL:', err.message);
    else {
        console.log(' Đã kết nối thành công tới Database ictu_roommate!');
        connection.release();
    }
});

// Middleware xác thực Token
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ message: "Vui lòng đăng nhập!" });

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ message: "Token không hợp lệ!" });
        req.user = user; 
        next(); 
    });
};

app.get('/', (req, res) => res.json({ message: 'Backend API Hệ thống tìm phòng trọ ICTU!' }));


// ==========================================
// 2. MODULE TÀI KHOẢN (Đăng ký, Đăng nhập, Profile)
// ==========================================

// Đăng ký tài khoản
app.post('/api/auth/register', async (req, res) => {
    try {
        const { full_name, email, password, phone, gender, role } = req.body;
        if (!full_name || !email || !password || !role) return res.status(400).json({ message: "Vui lòng nhập đủ thông tin!" });

        const checkSql = "SELECT * FROM users WHERE email = ? OR phone = ?";
        db.query(checkSql, [email, phone], async (err, results) => {
            if (err) return res.status(500).json({ error: err.message });
            if (results.length > 0) return res.status(400).json({ message: "Email hoặc SĐT đã tồn tại!" });

            const hashedPassword = await bcrypt.hash(password, 10);
            const insertSql = 'INSERT INTO users (full_name, email, password, phone, gender, role) VALUES (?, ?, ?, ?, ?, ?)';
            db.query(insertSql, [full_name, email, hashedPassword, phone, gender, role], (err2, result) => {
                if (err2) return res.status(500).json({ error: err2.message });
                res.status(201).json({ message: "Đăng ký thành công!", userId: result.insertId });
            });
        });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

// Đăng nhập
app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body; 
    const sql = 'SELECT * FROM users WHERE email = ? OR phone = ?';
    db.query(sql, [email, email], async (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        if (results.length === 0) return res.status(401).json({ message: "Tài khoản không tồn tại!" });

        const user = results[0];
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(401).json({ message: "Mật khẩu không chính xác!" });

        const token = jwt.sign({ id: user.user_id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1d' });
        res.json({ message: "Đăng nhập thành công!", token: token, user: { id: user.user_id, name: user.full_name, role: user.role, avatar: user.avatar } });
    });
});

// Quản lý thông tin cá nhân & Đổi mật khẩu
app.put('/api/users/profile', authenticateToken, upload.single('avatar'), (req, res) => {
    const userId = req.user.id;
    const { full_name, email, phone, gender, birth_year, major, old_password, new_password } = req.body;
    const avatarPath = req.file ? `/uploads/${req.file.filename}`.replace(/\\/g, '/') : null;

    if (email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ message: "Định dạng Email không hợp lệ!" });
        }
    }

    const executeUpdate = () => {
        if (new_password && new_password.trim() !== "") {
            db.query("SELECT password FROM users WHERE user_id = ?", [userId], async (err, results) => {
                if (err) return res.status(500).json({ error: err.message });
                const isMatch = await bcrypt.compare(old_password, results[0].password);
                if (!isMatch) return res.status(400).json({ message: "Mật khẩu cũ không chính xác!" });

                const hashedPassword = await bcrypt.hash(new_password, 10);
                let sql = "UPDATE users SET full_name = ?, email = ?, phone = ?, gender = ?, birth_year = ?, major = ?, password = ? WHERE user_id = ?";
                let params = [full_name, email, phone, gender, birth_year, major, hashedPassword, userId];
                if (avatarPath) { sql = "UPDATE users SET full_name = ?, email = ?, phone = ?, gender = ?, birth_year = ?, major = ?, password = ?, avatar = ? WHERE user_id = ?"; params = [full_name, email, phone, gender, birth_year, major, hashedPassword, avatarPath, userId]; }
                db.query(sql, params, (err2) => { if (err2) return res.status(500).json({ error: err2.message }); res.json({ message: "Cập nhật thành công!", avatar: avatarPath }); });
            });
        } else {
            let sql = "UPDATE users SET full_name = ?, email = ?, phone = ?, gender = ?, birth_year = ?, major = ? WHERE user_id = ?";
            let params = [full_name, email, phone, gender, birth_year, major, userId];
            if (avatarPath) { sql = "UPDATE users SET full_name = ?, email = ?, phone = ?, gender = ?, birth_year = ?, major = ?, avatar = ? WHERE user_id = ?"; params = [full_name, email, phone, gender, birth_year, major, avatarPath, userId]; }
            db.query(sql, params, (err) => { if (err) return res.status(500).json({ error: err.message }); res.json({ message: "Cập nhật thành công!", avatar: avatarPath }); });
        }
    };

    if (email) {
        db.query("SELECT user_id FROM users WHERE email = ? AND user_id != ?", [email, userId], (err, results) => {
            if (err) return res.status(500).json({ error: err.message });
            if (results.length > 0) return res.status(400).json({ message: "Email này đã được sử dụng bởi người khác!" });
            executeUpdate();
        });
    } else {
        executeUpdate();
    }
});


// ==========================================
// 3. MODULE PHÒNG TRỌ (Tin đăng, CRUD, AI Search)
// ==========================================

// Sinh viên tìm kiếm & Lọc phòng trọ
app.get('/api/rooms', (req, res) => {
    db.query("SELECT r.*, u.full_name AS landlord_name, u.phone AS phone, u.avatar FROM rooms r JOIN users u ON r.landlord_id = u.user_id WHERE r.status = 'available' ORDER BY r.created_at DESC", (err, results) => {
        if (err) return res.status(500).json({ error: err.message }); res.json({ data: results });
    });
});

// Danh sách phòng trọ của Chủ trọ
app.get('/api/my-rooms', authenticateToken, (req, res) => {
    db.query("SELECT r.*, u.full_name AS landlord_name, u.phone AS phone, u.avatar FROM rooms r JOIN users u ON r.landlord_id = u.user_id WHERE r.landlord_id = ?", [req.user.id], (err, results) => {
        if (err) return res.status(500).json(err); res.json(results);
    });
});

// Chủ trọ đăng tin phòng trọ
app.post('/api/rooms', authenticateToken, upload.array('images', 5), (req, res) => {
    const { title, price, area, address, description, distance, curfew, live_with_owner, allow_pets, air_conditioner, water_heater, refrigerator, kitchen } = req.body;
    const imagePaths = req.files && req.files.length > 0 ? req.files.map(f => `/uploads/${f.filename}`.replace(/\\/g, '/')).join(',') : null;
    
    db.query(`INSERT INTO rooms (title, price, area, address, description, image, distance, curfew, live_with_owner, allow_pets, landlord_id, air_conditioner, water_heater, refrigerator, kitchen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [title, price, area, address, description, imagePaths, distance || 0, curfew || 'Tự do', live_with_owner || 'Không', allow_pets || 'Có', req.user.id, air_conditioner || 'Không', water_heater || 'Không', refrigerator || 'Không', kitchen || 'Không'], (err) => {
        if (err) return res.status(500).json({ error: err.message }); 
        res.status(201).json({ message: "Đăng phòng thành công!" });
    });
});

// Cập nhật / Chỉnh sửa phòng trọ
app.put('/api/rooms/:id', authenticateToken, upload.array('images', 5), (req, res) => {
    const { title, price, area, address, description, distance, curfew, live_with_owner, allow_pets, air_conditioner, water_heater, refrigerator, kitchen } = req.body;
    const imagePaths = req.files && req.files.length > 0 ? req.files.map(f => `/uploads/${f.filename}`.replace(/\\/g, '/')).join(',') : null;
    
    let sql = imagePaths 
        ? `UPDATE rooms SET title=?, price=?, area=?, address=?, description=?, image=?, distance=?, curfew=?, live_with_owner=?, allow_pets=?, air_conditioner=?, water_heater=?, refrigerator=?, kitchen=? WHERE room_id=? AND landlord_id=?` 
        : `UPDATE rooms SET title=?, price=?, area=?, address=?, description=?, distance=?, curfew=?, live_with_owner=?, allow_pets=?, air_conditioner=?, water_heater=?, refrigerator=?, kitchen=? WHERE room_id=? AND landlord_id=?`;
    
    let params = imagePaths 
        ? [title, price, area, address, description, imagePaths, distance, curfew, live_with_owner, allow_pets, air_conditioner, water_heater, refrigerator, kitchen, req.params.id, req.user.id] 
        : [title, price, area, address, description, distance, curfew, live_with_owner, allow_pets, air_conditioner, water_heater, refrigerator, kitchen, req.params.id, req.user.id];
    
    db.query(sql, params, (err, result) => { 
        if (err) return res.status(500).json({ error: err.message }); 
        res.json({ message: "Cập nhật thành công!" }); 
    });
});

// Xóa phòng trọ
app.delete('/api/rooms/:id', authenticateToken, (req, res) => {
    db.query("DELETE FROM rooms WHERE room_id = ?", [req.params.id], (err) => { if (err) return res.status(500).json({ error: err.message }); res.json({ message: "Xóa thành công!" }); });
});

// TÌM KIẾM THÔNG MINH (AI SMART SEARCH) - Lọc phòng & Tìm bạn
app.post('/api/ai/smart-search', async (req, res) => {
    try {
        const { message } = req.body; 
        if (!message) return res.status(400).json({ message: "Vui lòng nhập câu hỏi!" });

        const model = genAI.getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" });

        const prompt = `
        Bạn là trợ lý AI thông minh của ứng dụng Tìm phòng trọ & Ghép phòng ICTU.
        Phân tích câu hỏi: "${message}"
        TRẢ VỀ DUY NHẤT 1 JSON:
        {
          "intent": "chat", "search_room" hoặc "search_roommate",
          "reply_message": "Câu nói giao tiếp tự nhiên, thân thiện (vd: 'Mình có mấy phòng dưới 2 triệu cho bạn nè!' hoặc 'Đã lọc xong nha!')",
          "criteria": {
             "min_price": null, "max_price": null, "min_distance": null, "max_distance": null, 
             "min_area": null, "max_area": null, "location": null, "curfew": null, 
             "allow_pets": null, "live_with_owner": null, "keyword": null,
             "air_conditioner": null, "water_heater": null, "refrigerator": null, "kitchen": null,
             "roommate_gender": null, "roommate_pet": null, "roommate_sleep": null,
             "roommate_cooking": null, "roommate_smoking": null, "roommate_study": null,
             "roommate_birth_year": null, "roommate_major": null
          }
        }
        QUY TẮC NGHIÊM NGẶT:
        1. intent: "search_room" (Tìm phòng), "search_roommate" (Tìm người), "chat" (Trò chuyện). Nếu câu có cả hỏi han và tìm kiếm, BẮT BUỘC ưu tiên intent tìm kiếm.
        2. TÌM PHÒNG CÓ TIỆN ÍCH (Lưu ý bẫy phủ định):
           - CHỈ gán "Có" nếu user THỰC SỰ MUỐN tiện ích đó. 
           - Bỏ qua (gán null) nếu user nói "không có điều hòa", "không cần máy lạnh", v.v.
           - Máy lạnh / điều hòa -> "air_conditioner"
           - Nóng lạnh -> "water_heater"
           - Tủ lạnh -> "refrigerator"
           - Bếp / nấu ăn -> "kitchen"
        3. QUY ĐỔI TIỀN TỆ: Mọi yêu cầu về giá (củ, lít, tr, triệu) BẮT BUỘC phải quy đổi ra số nguyên VNĐ (vd: "2 củ" -> 2000000, "1tr5" -> 1500000).
        4. BẮT BUỘC phải tạo ra "reply_message" dựa theo đúng câu hỏi của user.
        `;

        const result = await model.generateContent(prompt);
        const responseText = result.response.text().trim().replace(/```json/g, "").replace(/```/g, "").trim();
        const aiResponse = JSON.parse(responseText);
        
        console.log("AI PHÂN TÍCH YÊU CẦU:", aiResponse);

        if (aiResponse.intent === 'chat') {
            return res.status(200).json({ 
                success: true, 
                type: 'chat', 
                message: aiResponse.reply_message, 
                ai_understood: null, 
                data: [] 
            });
        }

        // ==========================================
        // TÌM BẠN CÙNG PHÒNG
        // ==========================================
        if (aiResponse.intent === 'search_roommate') {
            let sql = "SELECT p.*, u.full_name, u.gender as actual_gender, u.avatar, u.birth_year, u.major FROM roommate_profiles p JOIN users u ON p.user_id = u.user_id WHERE p.matching_status != 'Ở một mình'";
            let queryValues = [];

            function buildSmartLikeQuery(columnName, aiValue) {
                let valStr = aiValue.toString().toLowerCase();
                if (valStr.includes('khác') || valStr.includes('ngoài') || valStr.includes('không')) {
                    let actualVal = aiValue.replace(/(khác|ngoài|không phải|không thích|không học|không)\s*/i, '').trim();
                    sql += ` AND ${columnName} NOT LIKE ?`;
                    queryValues.push(`%${actualVal}%`);
                } else {
                    sql += ` AND ${columnName} LIKE ?`;
                    queryValues.push(`%${aiValue}%`);
                }
            }

            if (aiResponse.criteria.roommate_major) buildSmartLikeQuery('u.major', aiResponse.criteria.roommate_major);
            if (aiResponse.criteria.roommate_sleep) buildSmartLikeQuery('p.sleep_habit', aiResponse.criteria.roommate_sleep);
            if (aiResponse.criteria.roommate_cooking) buildSmartLikeQuery('p.cooking', aiResponse.criteria.roommate_cooking);
            if (aiResponse.criteria.roommate_study) buildSmartLikeQuery('p.study_schedule', aiResponse.criteria.roommate_study);

            if (aiResponse.criteria.roommate_gender) { sql += " AND u.gender = ?"; queryValues.push(aiResponse.criteria.roommate_gender); }
            if (aiResponse.criteria.roommate_birth_year) { sql += " AND u.birth_year = ?"; queryValues.push(aiResponse.criteria.roommate_birth_year); }
            if (aiResponse.criteria.roommate_pet) { sql += " AND p.pet = ?"; queryValues.push(aiResponse.criteria.roommate_pet); }
            if (aiResponse.criteria.roommate_smoking) { sql += " AND p.smoking = ?"; queryValues.push(aiResponse.criteria.roommate_smoking); }
            if (aiResponse.criteria.max_price) { sql += " AND p.budget <= ?"; queryValues.push(aiResponse.criteria.max_price); }

            db.query(sql, queryValues, (err, results) => {
                if (err) return res.status(500).json({ success: false, message: "Lỗi CSDL", error: err.message });
                // ĐÃ SỬA CÂU TRẢ LỜI CỦA AI TẠI ĐÂY
                return res.status(200).json({ 
                    success: true, 
                    type: 'roommate', 
                    message: results.length > 0 ? (aiResponse.reply_message || "Mình tìm thấy vài bạn nè!") : "Rất tiếc, mình chưa tìm thấy bạn nào theo yêu cầu.", 
                    ai_understood: aiResponse.criteria, 
                    data: results 
                });
            });
            return;
        }

        // ==========================================
        // TÌM PHÒNG TRỌ
        // ==========================================
        let sql = "SELECT r.*, u.full_name AS landlord_name, u.phone AS phone, u.avatar FROM rooms r JOIN users u ON r.landlord_id = u.user_id WHERE r.status = 'available'";
        let queryValues = [];
        
        if (aiResponse.criteria.min_price) { sql += " AND r.price >= ?"; queryValues.push(aiResponse.criteria.min_price); }
        if (aiResponse.criteria.max_price) { sql += " AND r.price <= ?"; queryValues.push(aiResponse.criteria.max_price); }
        if (aiResponse.criteria.min_distance) { sql += " AND r.distance >= ?"; queryValues.push(aiResponse.criteria.min_distance); }
        if (aiResponse.criteria.max_distance) { sql += " AND r.distance <= ?"; queryValues.push(aiResponse.criteria.max_distance); }
        if (aiResponse.criteria.min_area) { sql += " AND r.area >= ?"; queryValues.push(aiResponse.criteria.min_area); }
        if (aiResponse.criteria.max_area) { sql += " AND r.area <= ?"; queryValues.push(aiResponse.criteria.max_area); }
        if (aiResponse.criteria.curfew) { sql += " AND r.curfew LIKE ?"; queryValues.push(`%${aiResponse.criteria.curfew}%`); }
        if (aiResponse.criteria.allow_pets) { sql += " AND r.allow_pets = ?"; queryValues.push(aiResponse.criteria.allow_pets); }
        if (aiResponse.criteria.live_with_owner) { sql += " AND r.live_with_owner = ?"; queryValues.push(aiResponse.criteria.live_with_owner); }
        
        const checkFeature = (val) => val && val.toString().toLowerCase() === "có";
        if (checkFeature(aiResponse.criteria.air_conditioner)) { sql += " AND (r.air_conditioner = ? OR r.air_conditioner = '1')"; queryValues.push('Có'); }
        if (checkFeature(aiResponse.criteria.water_heater)) { sql += " AND (r.water_heater = ? OR r.water_heater = '1')"; queryValues.push('Có'); }
        if (checkFeature(aiResponse.criteria.refrigerator)) { sql += " AND (r.refrigerator = ? OR r.refrigerator = '1')"; queryValues.push('Có'); }
        if (checkFeature(aiResponse.criteria.kitchen)) { sql += " AND (r.kitchen = ? OR r.kitchen = '1')"; queryValues.push('Có'); }

        // THUẬT TOÁN CHẺ TỪ KHÓA ĐA LUỒNG
        function buildMultiColumnSearch(text) {
            if (!text || text.trim() === "") return;
            const words = text.split(/\s+/).filter(w => w.trim() !== '');
            if (words.length > 0) {
                sql += " AND (";
                const wordConditions = [];
                words.forEach(word => {
                    wordConditions.push("(r.address LIKE ? OR r.title LIKE ? OR r.description LIKE ?)");
                    queryValues.push(`%${word}%`, `%${word}%`, `%${word}%`);
                });
                sql += wordConditions.join(" AND ");
                sql += ")";
            }
        }

        buildMultiColumnSearch(aiResponse.criteria.location);
        buildMultiColumnSearch(aiResponse.criteria.keyword);

        db.query(sql, queryValues, (err, results) => {
            if (err) return res.status(500).json({ success: false, message: "Lỗi CSDL", error: err.message });
            // ĐÃ SỬA CÂU TRẢ LỜI CỦA AI TẠI ĐÂY
            return res.status(200).json({ 
                success: true, 
                type: 'room', 
                message: results.length > 0 ? (aiResponse.reply_message || "Mình tìm thấy kết quả đây!") : "Rất tiếc, chưa tìm thấy phòng nào phù hợp với bạn.", 
                ai_understood: aiResponse.criteria, 
                data: results 
            });
        });

    } catch (error) { 
        console.error("LỖI AI:", error);
        res.status(500).json({ success: false, message: "Hệ thống AI đang bận!" }); 
    }
});


// ==========================================
// 4. MODULE LIÊN HỆ (Nhắn tin, Hộp thư)
// ==========================================

// Lấy danh sách hộp thoại (Conversations)
app.get('/api/conversations', authenticateToken, (req, res) => {
    const userId = req.user.id;
    const sql = `
        SELECT 
            u.user_id AS id, 
            u.full_name, 
            u.avatar,
            m1.content AS last_message,
            m1.sent_at,
            m1.sender_id AS last_sender_id,
            m1.is_read
        FROM users u 
        JOIN (
            SELECT 
                IF(sender_id = ?, receiver_id, sender_id) AS partner_id, 
                MAX(sent_at) AS max_time 
            FROM messages 
            WHERE sender_id = ? OR receiver_id = ?
            GROUP BY partner_id
        ) m2 ON u.user_id = m2.partner_id
        JOIN messages m1 ON m1.sent_at = m2.max_time 
            AND ((m1.sender_id = ? AND m1.receiver_id = u.user_id) OR (m1.receiver_id = ? AND m1.sender_id = u.user_id))
        WHERE u.user_id != ?
        ORDER BY m1.sent_at DESC
    `;
    db.query(sql, [userId, userId, userId, userId, userId, userId], (err, results) => { 
        if (err) return res.status(500).json({ error: err.message });
        res.json({ data: results }); 
    });
});

// Lấy chi tiết tin nhắn với 1 người cụ thể
app.get('/api/messages/:otherUserId', authenticateToken, (req, res) => {
    db.query("SELECT * FROM messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)", [req.user.id, req.params.otherUserId, req.params.otherUserId, req.user.id], (err, results) => { res.json({ data: results }); });
});

// Gửi tin nhắn mới
app.post('/api/messages', authenticateToken, (req, res) => {
    db.query("INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)", [req.user.id, req.body.receiver_id, req.body.content], (err) => { res.status(201).json({ message: "Gửi thành công!" }); });
});

// Đánh dấu đã đọc tin nhắn
app.put('/api/messages/mark-read', authenticateToken, (req, res) => {
    const { sender_id } = req.body;
    db.query("UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0", [sender_id, req.user.id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true });
    });
});


// ==========================================
// 5. MODULE GHÉP NGƯỜI Ở CHUNG
// ==========================================

// Tạo / Cập nhật hồ sơ ghép phòng
app.post('/api/profiles', authenticateToken, upload.array('room_images', 5), (req, res) => {
    const { budget, preferred_gender, preferred_people, cleanliness_level, smoking, pet, sleep_habit, study_schedule, cooking, matching_status } = req.body;
    const status = matching_status || 'Đang tìm ghép';
    const imagePaths = req.files && req.files.length > 0 ? req.files.map(f => `/uploads/${f.filename}`.replace(/\\/g, '/')).join(',') : null;
    let sql = imagePaths ? `INSERT INTO roommate_profiles (user_id, budget, preferred_gender, preferred_people, cleanliness_level, smoking, pet, sleep_habit, study_schedule, cooking, matching_status, room_image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE budget=VALUES(budget), preferred_gender=VALUES(preferred_gender), preferred_people=VALUES(preferred_people), cleanliness_level=VALUES(cleanliness_level), smoking=VALUES(smoking), pet=VALUES(pet), sleep_habit=VALUES(sleep_habit), study_schedule=VALUES(study_schedule), cooking=VALUES(cooking), matching_status=VALUES(matching_status), room_image=VALUES(room_image)` : `INSERT INTO roommate_profiles (user_id, budget, preferred_gender, preferred_people, cleanliness_level, smoking, pet, sleep_habit, study_schedule, cooking, matching_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE budget=VALUES(budget), preferred_gender=VALUES(preferred_gender), preferred_people=VALUES(preferred_people), cleanliness_level=VALUES(cleanliness_level), smoking=VALUES(smoking), pet=VALUES(pet), sleep_habit=VALUES(sleep_habit), study_schedule=VALUES(study_schedule), cooking=VALUES(cooking), matching_status=VALUES(matching_status)`;
    let params = imagePaths ? [req.user.id, budget, preferred_gender, preferred_people, cleanliness_level, smoking, pet, sleep_habit, study_schedule, cooking, status, imagePaths] : [req.user.id, budget, preferred_gender, preferred_people, cleanliness_level, smoking, pet, sleep_habit, study_schedule, cooking, status];
    db.query(sql, params, (err) => { if (err) return res.status(500).json({ error: err.message }); res.status(200).json({ message: "Lưu thành công!" }); });
});

// Xem hồ sơ của bản thân
app.get('/api/profiles/me', authenticateToken, (req, res) => {
    db.query("SELECT * FROM roommate_profiles WHERE user_id = ?", [req.user.id], (err, results) => { if (err) return res.status(500).json(err); res.json({ data: results.length > 0 ? results[0] : null }); });
});

// Xem hồ sơ của người khác
app.get('/api/profiles/user/:id', authenticateToken, (req, res) => {
    const sql = `SELECT p.*, u.full_name, u.gender as actual_gender, u.avatar, u.birth_year, u.major FROM roommate_profiles p JOIN users u ON p.user_id = u.user_id WHERE p.user_id = ?`;
    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).json(err);
        res.json({ data: results.length > 0 ? results[0] : null });
    });
});

// Hệ thống đề xuất Top-K người phù hợp
app.get('/api/matches/recommendations', authenticateToken, (req, res) => {
    db.query("SELECT * FROM roommate_profiles WHERE user_id = ?", [req.user.id], (err, myProf) => {
        if (err || myProf.length === 0) return res.status(400).json({ message: "Cần tạo hồ sơ!" });
        const myProfile = myProf[0];
        
        const sqlOthers = `
            SELECT p.*, u.full_name, u.gender as actual_gender, u.avatar, u.birth_year, u.major,
                   (SELECT status FROM roommate_matches WHERE sender_id = ? AND receiver_id = p.user_id ORDER BY created_at DESC LIMIT 1) AS match_status
            FROM roommate_profiles p JOIN users u ON p.user_id = u.user_id 
            WHERE p.user_id != ? AND (p.matching_status IS NULL OR p.matching_status != 'Ở một mình')
        `;
        db.query(sqlOthers, [req.user.id, req.user.id], (err, others) => {
            if (err) return res.status(500).json(err);
            const recommendations = others.map(other => {
                let score = 0; 
                
                //BỘ LỌC ĐÈN ĐỎ (Deal-breaker): Xung đột lối sống cốt lõi 
                const mySmoking = myProfile.smoking;
                const otherSmoking = other.smoking;

                // Chiều 1: Mình KHÔNG hút nhưng đối phương CÓ hút
                const iHateSmoke = (mySmoking === 0 || mySmoking === 'Không') && (otherSmoking === 1 || otherSmoking === 'Có');
                
                // Chiều 2: Mình CÓ hút nhưng đối phương KHÔNG hút
                const theyHateSmoke = (mySmoking === 1 || mySmoking === 'Có') && (otherSmoking === 0 || otherSmoking === 'Không');

                // Nếu dính 1 trong 2 chiều
                if (iHateSmoke || theyHateSmoke) {
                    return { user_id: other.user_id, match_score: 0 }; 
                }

                //BẮT ĐẦU CHẤM ĐIỂM 
                // 1. Giới tính (25 điểm) 
                if (myProfile.preferred_gender === 'Không quan trọng' || myProfile.preferred_gender === other.actual_gender) score += 25;

                // 2. Ngân sách (20 điểm)
                const budgetDiff = Math.abs(myProfile.budget - other.budget);
                if (budgetDiff === 0) score += 20; 
                else if (budgetDiff <= 500000) score += 15; 
                else if (budgetDiff <= 1000000) score += 5;

                // 3. Mức độ sạch sẽ (10 điểm)
                const cleanDiff = Math.abs(myProfile.cleanliness_level - other.cleanliness_level);
                if (cleanDiff === 0) score += 10; // Trùng khớp tuyệt đối
                else if (cleanDiff === 1) score += 5; // Lệch 1 mức

                // 4. Giờ giấc ngủ (10 điểm)
                if (myProfile.sleep_habit === 'Linh hoạt' || other.sleep_habit === 'Linh hoạt' || myProfile.sleep_habit === other.sleep_habit) score += 10;

                // 5. Hút thuốc (10 điểm)
                if (myProfile.smoking === 'Linh hoạt' || other.smoking === 'Linh hoạt' || myProfile.smoking === other.smoking) score += 10;

                // 6. Nuôi thú cưng (10 điểm)
                if (myProfile.pet === other.pet) score += 10;

                // 7. Nấu ăn (5 điểm)
                if (myProfile.cooking === 'Linh hoạt' || other.cooking === 'Linh hoạt' || myProfile.cooking === other.cooking) score += 5;

                // 8. Lịch học tập (5 điểm)
                if (myProfile.study_schedule === 'Không cố định' || other.study_schedule === 'Không cố định' || myProfile.study_schedule === other.study_schedule) score += 5;

                // 9. Số người ở chung (5 điểm)
                if (myProfile.preferred_people === other.preferred_people) score += 5;

                return { 
                    user_id: other.user_id, 
                    full_name: other.full_name, 
                    avatar: other.avatar, 
                    match_score: score, 
                    match_status: other.match_status, 
                    details: other 
                };
            });
            
            //  Lọc bỏ triệt để những người dính Deal-breaker (0 điểm)
            const validRecommendations = recommendations.filter(r => r.match_score > 0);
            
            // Sắp xếp danh sách từ cao xuống thấp
            validRecommendations.sort((a, b) => b.match_score - a.match_score);
            
            // Trả về Top 10 người đỉnh nhất
            res.json({ data: validRecommendations.slice(0, 10) });
        });
    });
});

// Gửi yêu cầu kết nối
app.post('/api/matches/request', authenticateToken, (req, res) => {
    db.query("SELECT * FROM roommate_matches WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'", [req.user.id, req.body.receiver_id], (err, results) => {
        if (results.length > 0) return res.status(400).json({ message: "Đã gửi!" });
        db.query("INSERT INTO roommate_matches (sender_id, receiver_id, status) VALUES (?, ?, 'pending')", [req.user.id, req.body.receiver_id], (err2) => { res.status(201).json({ message: "Đã gửi!" }); });
    });
});

// Lấy danh sách yêu cầu kết nối được gửi đến
app.get('/api/matches/received', authenticateToken, (req, res) => {
    db.query("SELECT rm.*, u.full_name, u.avatar FROM roommate_matches rm JOIN users u ON rm.sender_id = u.user_id WHERE rm.receiver_id = ? AND rm.status = 'pending' ORDER BY rm.created_at DESC", [req.user.id], (err, results) => { res.json({ data: results }); });
});

// Chấp nhận / Từ chối yêu cầu kết nối
app.put('/api/matches/respond', authenticateToken, (req, res) => {
    db.query("UPDATE roommate_matches SET status = ? WHERE match_id = ? AND receiver_id = ?", [req.body.status, req.body.match_id, req.user.id], (err) => { res.json({ success: true }); });
});

// Lấy danh sách bạn cùng phòng đã ghép thành công
app.get('/api/matches/accepted', authenticateToken, (req, res) => {
    db.query("SELECT DISTINCT u.user_id, u.full_name, u.avatar FROM roommate_matches rm JOIN users u ON (u.user_id = rm.sender_id OR u.user_id = rm.receiver_id) WHERE (rm.sender_id = ? OR rm.receiver_id = ?) AND rm.status = 'accepted' AND u.user_id != ?", [req.user.id, req.user.id, req.user.id], (err, results) => { res.json({ data: results }); });
});

// Hủy ghép phòng
app.delete('/api/matches/unmatch/:otherUserId', authenticateToken, (req, res) => {
    db.query("DELETE FROM roommate_matches WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)", [req.user.id, req.params.otherUserId, req.params.otherUserId, req.user.id], (err) => { res.json({ success: true }); });
});

// Đề xuất phòng trọ dựa trên ngân sách ghép phòng
app.get('/api/matches/recommended-rooms', authenticateToken, (req, res) => {
    db.query("SELECT budget FROM roommate_profiles WHERE user_id = ?", [req.user.id], (err, profileRes) => {
        if (err) return res.status(500).json({ error: err.message });
        if (profileRes.length === 0 || !profileRes[0].budget) {
            return res.json({ data: [] });
        }
        const myBudget = profileRes[0].budget;
        const sqlRooms = `
            SELECT r.*, u.full_name AS landlord_name, u.phone AS phone, u.avatar 
            FROM rooms r 
            JOIN users u ON r.landlord_id = u.user_id 
            WHERE r.status = 'available' 
            ORDER BY ABS(r.price - ?) ASC, r.distance ASC 
            LIMIT 10
        `;
        db.query(sqlRooms, [myBudget], (err2, roomsRes) => {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json({ data: roomsRes });
        });
    });
});


// ==========================================
// 6. MODULE QUẢN TRỊ DỮ LIỆU CƠ BẢN (Admin)
// ==========================================

// Quản lý trạng thái phòng trọ (Còn phòng / Đã thuê)
app.post('/api/rooms/update-status', (req, res) => {
    db.query("UPDATE rooms SET status = ? WHERE room_id = ?", [req.body.status, req.body.room_id], (err) => { if (err) return res.status(500).json({ message: "Lỗi" }); res.json({ success: true }); });
});

// Quản lý thống kê tổng quan
app.get('/api/admin/stats', authenticateToken, (req, res) => {
    db.query(`SELECT (SELECT COUNT(*) FROM users WHERE role = 'student') as total_students, (SELECT COUNT(*) FROM users WHERE role = 'landlord') as total_landlords, (SELECT COUNT(*) FROM rooms) as total_rooms`, (err, results) => { res.json({ data: results[0] }); });
});

// Quản lý các tin đăng phòng trọ (Toàn hệ thống)
app.get('/api/admin/rooms', authenticateToken, (req, res) => { 
    db.query("SELECT r.*, u.full_name AS landlord_name FROM rooms r JOIN users u ON r.landlord_id = u.user_id ORDER BY r.created_at DESC", (err, results) => { res.json({ data: results }); }); 
});

// Quản lý người dùng
app.get('/api/admin/users', authenticateToken, (req, res) => { 
    db.query("SELECT user_id, full_name, email, phone, role, gender FROM users WHERE role != 'admin' ORDER BY user_id DESC", (err, results) => { res.json({ data: results }); }); 
});

// Xóa người dùng (kéo theo xóa phòng của họ)
app.delete('/api/admin/users/:id', authenticateToken, (req, res) => { 
    db.query("DELETE FROM rooms WHERE landlord_id = ?", [req.params.id], () => { db.query("DELETE FROM users WHERE user_id = ?", [req.params.id], () => { res.json({ success: true }); }); }); 
});

// Quản lý Báo cáo vi phạm (Tạo báo cáo mới)
app.post('/api/reports', authenticateToken, (req, res) => {
    const { reported_user_id, reported_room_id, reason } = req.body;
    if (!reason) return res.status(400).json({ message: "Vui lòng nhập lý do báo cáo!" });

    const sql = "INSERT INTO reports (reporter_id, reported_user_id, reported_room_id, reason) VALUES (?, ?, ?, ?)";
    db.query(sql, [req.user.id, reported_user_id || null, reported_room_id || null, reason], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.status(201).json({ message: "Đã gửi báo cáo cho Quản trị viên!" });
    });
});

// Xem danh sách báo cáo
app.get('/api/admin/reports', authenticateToken, (req, res) => {
    const sql = `
        SELECT r.*, 
               u1.full_name AS reporter_name, u1.avatar AS reporter_avatar,
               u2.full_name AS reported_user_name, u2.role AS reported_role,
               rm.title AS room_title
        FROM reports r
        JOIN users u1 ON r.reporter_id = u1.user_id
        LEFT JOIN users u2 ON r.reported_user_id = u2.user_id
        LEFT JOIN rooms rm ON r.reported_room_id = rm.room_id
        ORDER BY r.created_at DESC
    `;
    db.query(sql, (err, results) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ data: results });
    });
});

// Xóa báo cáo (Đã xử lý xong)
app.delete('/api/admin/reports/:id', authenticateToken, (req, res) => {
    db.query("DELETE FROM reports WHERE report_id = ?", [req.params.id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, message: "Đã xóa báo cáo" });
    });
});

// ==========================================
// 7. KHỞI ĐỘNG SERVER
// ==========================================
const PORT = process.env.PORT || 3006;
app.listen(PORT, () => { console.log(` Server đang chạy tại: http://localhost:${PORT}`); });