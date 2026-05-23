
        // --- LEAFLET INITIALIZATION ---
        const vnCenter = [16.0756, 108.1518];
        const defaultZoom = 14;
        
        const map = L.map('map', {
            zoomControl: true
        }).setView(vnCenter, defaultZoom);
        
        map.zoomControl.setPosition('topright');

        let markerClusterGroup = L.markerClusterGroup({
            zoomToBoundsOnClick: false,
            spiderfyOnMaxZoom: false,
            showCoverageOnHover: false,
            maxClusterRadius: 60
        });

        markerClusterGroup.on('clusterclick', function (a) {
            let children = a.layer.getAllChildMarkers();
            let totalElec = 0;
            let totalWater = 0;
            let isHousehold = false;
            let typeCounts = {};

            children.forEach(m => {
                if (m.options.isHousehold) {
                    isHousehold = true;
                    totalElec += (m.options.elec || 0);
                    totalWater += (m.options.water || 0);
                } else if (m.options.assetType) {
                    let t = m.options.assetType;
                    typeCounts[t] = (typeCounts[t] || 0) + 1;
                }
            });

            let content = `<div style="padding:10px; font-family:'Outfit',sans-serif; min-width: 180px;">`;
            content += `<div style="font-size:16px; font-weight:700; color:#0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 8px;">Thông tin Cụm (${children.length} điểm)</div>`;
            
            if (isHousehold) {
                content += `
                    <div style="display:flex; justify-content:space-between; margin-bottom: 6px;">
                        <span style="color:#64748b; font-size:13px;">Tổng Điện:</span>
                        <span style="font-weight:600; color:#ef4444; font-size:14px;">${totalElec.toFixed(1)} kWh</span>
                    </div>
                    <div style="display:flex; justify-content:space-between; margin-bottom: 6px;">
                        <span style="color:#64748b; font-size:13px;">Tổng Nước:</span>
                        <span style="font-weight:600; color:#3b82f6; font-size:14px;">${totalWater.toFixed(1)} m³</span>
                    </div>
                `;
            } else {
                for (let type in typeCounts) {
                    content += `<div style="display:flex; justify-content:space-between; margin-bottom: 4px; font-size: 13px;"><span style="color:#64748b;">${type}:</span><span style="font-weight:600; color:#0f172a;">${typeCounts[type]}</span></div>`;
                }
            }
            
            content += `</div>`;
            
            L.popup()
                .setLatLng(a.layer.getLatLng())
                .setContent(content)
                .openOn(map);
        });

        map.addLayer(markerClusterGroup);
 
        const darkTiles = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
            subdomains: 'abcd', maxZoom: 20
        });

        const lightTiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19
        });

        darkTiles.addTo(map);
        let currentTheme = 'dark';

        // --- APPLICATION DATA STATE ---
        let sessionUser = null;
        let sessionRoles = [];
        let allAssets = [];
        let allHouseholds = [];
        let mapMarkers = {};
        let activeMarker = null;
        let selectedAsset = null;
        let selectedBase64Image = null;
        let selectedImageFilename = null;
        let activeMode = 'urban'; // 'urban' or 'household'

        // --- TOAST SYSTEM ---
        const toastEl = document.getElementById('toast');
        const toastIconEl = document.getElementById('toast-icon');
        const toastMessageEl = document.getElementById('toast-message');
        let toastTimeout = null;

        function showToast(message, type = 'info', duration = 4000) {
            clearTimeout(toastTimeout);
            toastEl.className = `toast ${type}`;
            let iconMarkup = '<i class="fa-solid fa-circle-info"></i>';
            if (type === 'success') iconMarkup = '<i class="fa-solid fa-circle-check"></i>';
            if (type === 'danger') iconMarkup = '<i class="fa-solid fa-circle-exclamation"></i>';
            toastIconEl.innerHTML = iconMarkup;
            toastMessageEl.innerText = message;
            toastEl.classList.add('show');
            toastTimeout = setTimeout(() => {
                toastEl.classList.remove('show');
            }, duration);
        }

        // --- ICONS SELECTOR ---
        function getAssetIcon(type) {
            switch(type) {
                case 'Cống thoát nước': return '<i class="fa-solid fa-water"></i>';
                case 'Đèn đường': return '<i class="fa-solid fa-lightbulb"></i>';
                case 'Trạm biến áp': return '<i class="fa-solid fa-bolt"></i>';
                case 'Thùng rác': return '<i class="fa-solid fa-trash"></i>';
                case 'Cây xanh': return '<i class="fa-solid fa-tree"></i>';
                case 'Hộ Dân': return '<i class="fa-solid fa-house-chimney"></i>';
                default: return '<i class="fa-solid fa-circle-dot"></i>';
            }
        }

        // --- REGISTER GLOBAL DIALOG ACTIONS ---
        function setupModal(triggerBtnId, modalOverlayId, closeBtnId, beforeOpenFn = null) {
            const trigger = document.getElementById(triggerBtnId);
            const overlay = document.getElementById(modalOverlayId);
            const close = document.getElementById(closeBtnId);

            if (trigger) {
                trigger.addEventListener('click', () => {
                    if (beforeOpenFn) beforeOpenFn();
                    overlay.style.display = 'flex';
                });
            }
            if (close) {
                close.addEventListener('click', () => overlay.style.display = 'none');
            }
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) overlay.style.display = 'none';
            });
        }

        // --- SESSION AND AUTH FLOW ---
        const loginOverlay = document.getElementById('login-overlay');
        const loginForm = document.getElementById('login-form');
        const loginUsr = document.getElementById('login-usr');
        const loginPwd = document.getElementById('login-pwd');
        const btnLogout = document.getElementById('btn-logout');

        function checkSession() {
            fetch('/api/method/ha_tang_do_thi.api.get_user_info')
            .then(res => res.json())
            .then(data => {
                const info = data.message || {};
                if (info.user === "Guest") {
                    loginOverlay.style.display = 'flex';
                    btnLogout.style.display = 'none';
                } else {
                    loginOverlay.style.display = 'none';
                    btnLogout.style.display = 'block';
                    sessionUser = info.user;
                    sessionRoles = info.roles || [];
                    
                    // Render Profile in UI
                    let badgeColor = 'rgba(56, 189, 248, 0.15)';
                    let primaryRole = 'Normal User';
                    if (sessionRoles.includes("System Manager") || sessionRoles.includes("Smart City Manager")) {
                        primaryRole = 'Quản trị viên';
                        badgeColor = 'rgba(239, 68, 68, 0.15)';
                    } else if (sessionRoles.includes("Smart City Household")) {
                        primaryRole = 'Chủ Hộ Gia Đình';
                        badgeColor = 'rgba(16, 185, 129, 0.15)';
                    }
                    
                    document.getElementById('user-profile-details').innerHTML = `
                        <div style="font-weight:700; color:white; font-size:14px;">${info.first_name || info.user}</div>
                        <span class="role-badge" style="background:${badgeColor}">${primaryRole}</span>
                    `;
                    
                    setupRoleVisuals();
                }
            })
            .catch(err => {
                console.error("Session check error:", err);
                loginOverlay.style.display = 'flex';
            });
        }

        loginForm.addEventListener('submit', () => {
            const usr = loginUsr.value.trim();
            const pwd = loginPwd.value;
            
            if (!usr || !pwd) return;
            
            showToast("Đang xác thực thông tin đăng nhập...", "info");
            
            fetch('/api/method/login', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({usr, pwd})
            })
            .then(res => {
                if (!res.ok) throw new Error("Thông tin đăng nhập không chính xác.");
                return res.json();
            })
            .then(data => {
                showToast("Đăng nhập hệ thống thành công!", "success");
                checkSession();
            })
            .catch(err => {
                console.error(err);
                showToast("Đăng nhập thất bại. Vui lòng kiểm tra lại email hoặc mật khẩu.", "danger");
            });
        });

        // --- NEW GLOBAL STATE ---
        let isReportingHouseholdIncident = false;

        btnLogout.addEventListener('click', () => {
            fetch('/api/method/ha_tang_do_thi.api.custom_logout')
            .then(() => {
                showToast("Đã đăng xuất tài khoản.", "info");
                window.location.reload();
            });
        });

        // Pay bills mock button
        document.getElementById('btn-pay-mock').addEventListener('click', () => {
            showToast("Tính năng thanh toán trực tuyến qua Napas/Momo đang được xử lý!", "success");
            setTimeout(() => {
                const alertEl = document.getElementById('hh-bill-alert');
                alertEl.className = "bill-alert bill-paid";
                alertEl.innerHTML = "<span><i class='fa-solid fa-circle-check'></i> Hóa đơn tháng này đã thanh toán</span>";
            }, 1000);
        });

        // --- AUTH FORMS TOGGLE HANDLERS ---
        document.getElementById('link-go-otp-login').addEventListener('click', () => {
            document.getElementById('auth-mode-login').style.display = 'none';
            document.getElementById('auth-mode-otp-login').style.display = 'flex';
        });
        document.getElementById('link-back-login').addEventListener('click', () => {
            document.getElementById('auth-mode-otp-login').style.display = 'none';
            document.getElementById('auth-mode-login').style.display = 'flex';
        });
        document.getElementById('link-go-register').addEventListener('click', () => {
            document.getElementById('auth-mode-login').style.display = 'none';
            document.getElementById('auth-mode-register').style.display = 'flex';
        });
        document.getElementById('link-go-login').addEventListener('click', () => {
            document.getElementById('auth-mode-register').style.display = 'none';
            document.getElementById('auth-mode-login').style.display = 'flex';
        });
        document.getElementById('link-go-forgot-pwd').addEventListener('click', () => {
            document.getElementById('auth-mode-login').style.display = 'none';
            document.getElementById('auth-mode-forgot').style.display = 'flex';
        });
        document.getElementById('link-forgot-back-login').addEventListener('click', () => {
            document.getElementById('auth-mode-forgot').style.display = 'none';
            document.getElementById('auth-mode-login').style.display = 'flex';
        });

        // Register role choice toggle
        const regRoleSelect = document.getElementById('reg-role');
        const regCitizenVerif = document.getElementById('reg-citizen-verification');
        const regAdminPwdFields = document.getElementById('reg-admin-password-fields');

        regRoleSelect.addEventListener('change', () => {
            if (regRoleSelect.value === 'Smart City User') {
                regCitizenVerif.style.display = 'flex';
                regAdminPwdFields.style.display = 'none';
            } else {
                regCitizenVerif.style.display = 'none';
                regAdminPwdFields.style.display = 'flex';
            }
        });

        // --- OTP SIGN-IN FOR CITIZENS ---
        const btnSendLoginOtp = document.getElementById('btn-send-login-otp');
        const btnOtpLoginSubmit = document.getElementById('btn-otp-login-submit');
        const otpLoginEmail = document.getElementById('otp-login-email');
        const otpLoginCode = document.getElementById('otp-login-code');
        const otpLoginCodeGroup = document.getElementById('otp-login-code-group');

        btnSendLoginOtp.addEventListener('click', () => {
            const email = otpLoginEmail.value.trim();
            if (!email) {
                showToast("Vui lòng nhập Email!", "danger");
                return;
            }
            showToast("Đang gửi mã OTP đăng nhập...", "info");
            btnSendLoginOtp.disabled = true;
            btnSendLoginOtp.innerText = "Đang gửi...";

            fetch('/api/method/ha_tang_do_thi.api.send_otp', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, purpose: 'login'})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "Lỗi gửi OTP"); });
                return res.json();
            })
            .then(data => {
                showToast("Mã OTP đã được gửi đến email của bạn!", "success");
                otpLoginCodeGroup.style.display = 'block';
                btnOtpLoginSubmit.style.display = 'block';
                otpLoginEmail.disabled = true;
                btnSendLoginOtp.innerText = "Đã gửi";
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Gửi OTP thất bại. Email chưa đăng ký hoặc tài khoản bị khóa/chờ duyệt.", "danger");
                btnSendLoginOtp.disabled = false;
                btnSendLoginOtp.innerText = "Gửi mã";
            });
        });

        btnOtpLoginSubmit.addEventListener('click', () => {
            const email = otpLoginEmail.value.trim();
            const otp = otpLoginCode.value.trim();
            if (!email || !otp) {
                showToast("Vui lòng nhập đầy đủ mã OTP!", "danger");
                return;
            }
            showToast("Đang xác thực OTP...", "info");

            fetch('/api/method/ha_tang_do_thi.api.verify_otp_login', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, otp})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "OTP sai"); });
                return res.json();
            })
            .then(data => {
                showToast("Đăng nhập hệ thống bằng OTP thành công!", "success");
                window.location.reload();
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Xác thực thất bại. Mã OTP không đúng hoặc đã hết hạn.", "danger");
            });
        });

        // --- OTP SIGN-UP FOR CITIZENS ---
        const btnSendRegOtp = document.getElementById('btn-send-reg-otp');
        const btnRegOtpSubmit = document.getElementById('btn-reg-otp-submit');
        const regName = document.getElementById('reg-name');
        const regEmail = document.getElementById('reg-email');
        const regOtpCode = document.getElementById('reg-otp-code');
        const regOtpCodeGroup = document.getElementById('reg-otp-code-group');

        btnSendRegOtp.addEventListener('click', () => {
            const name = regName.value.trim();
            const email = regEmail.value.trim();
            if (!name || !email) {
                showToast("Họ tên và Email không được để trống!", "danger");
                return;
            }
            showToast("Đang gửi mã đăng ký OTP...", "info");
            btnSendRegOtp.disabled = true;
            btnSendRegOtp.innerText = "Đang gửi...";

            fetch('/api/method/ha_tang_do_thi.api.send_otp', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, purpose: 'register'})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "Lỗi gửi OTP"); });
                return res.json();
            })
            .then(data => {
                if (data.message && data.message.status === 'pending') {
                    showToast(data.message.message, "warning");
                    btnSendRegOtp.disabled = false;
                    btnSendRegOtp.innerText = "Gửi lại mã";
                    return;
                }
                showToast("Mã OTP đã được gửi thành công!", "success");
                regOtpCodeGroup.style.display = 'block';
                regName.disabled = true;
                regEmail.disabled = true;
                regRoleSelect.disabled = true;
                btnSendRegOtp.innerText = "Đã gửi";
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Gửi OTP đăng ký thất bại. Email đã được sử dụng.", "danger");
                btnSendRegOtp.disabled = false;
                btnSendRegOtp.innerText = "Gửi mã OTP";
            });
        });

        btnRegOtpSubmit.addEventListener('click', () => {
            const name = regName.value.trim();
            const email = regEmail.value.trim();
            const otp = regOtpCode.value.trim();
            if (!email || !otp) {
                showToast("Vui lòng điền mã OTP xác thực!", "danger");
                return;
            }
            showToast("Đang hoàn thành đăng ký...", "info");

            fetch('/api/method/ha_tang_do_thi.api.register_otp_user', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, first_name: name, otp})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "Lỗi tạo tài khoản"); });
                return res.json();
            })
            .then(data => {
                showToast("Đăng ký thành công và tự động đăng nhập!", "success");
                window.location.reload();
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Mã xác thực OTP sai hoặc đã hết hạn.", "danger");
            });
        });

        // --- ADMINISTRATIVE REGISTRATIONS (WAIT FOR APPROVAL) ---
        const btnRegPendingSubmit = document.getElementById('btn-reg-pending-submit');
        const regPwd = document.getElementById('reg-pwd');
        const regPwdConfirm = document.getElementById('reg-pwd-confirm');

        btnRegPendingSubmit.addEventListener('click', () => {
            const name = regName.value.trim();
            const email = regEmail.value.trim();
            const role = regRoleSelect.value;
            const pwd = regPwd.value;
            const pwdConfirm = regPwdConfirm.value;

            if (!name || !email || !role || !pwd || !pwdConfirm) {
                showToast("Vui lòng điền đầy đủ tất cả thông tin!", "danger");
                return;
            }
            if (pwd.length < 6) {
                showToast("Mật khẩu tối thiểu phải từ 6 ký tự!", "danger");
                return;
            }
            if (pwd !== pwdConfirm) {
                showToast("Mật khẩu xác nhận không chính xác!", "danger");
                return;
            }

            showToast("Đang tạo yêu cầu đăng ký...", "info");

            fetch('/api/method/ha_tang_do_thi.api.register_pending_user', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, password: pwd, first_name: name, role})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "Lỗi gửi đăng ký"); });
                return res.json();
            })
            .then(data => {
                showToast("Gửi yêu cầu đăng ký thành công! Đang chờ BQL phê duyệt.", "success");
                // Reset form
                regName.value = "";
                regEmail.value = "";
                regPwd.value = "";
                regPwdConfirm.value = "";
                regName.disabled = false;
                regEmail.disabled = false;
                regRoleSelect.disabled = false;
                document.getElementById('auth-mode-register').style.display = 'none';
                document.getElementById('auth-mode-login').style.display = 'flex';
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Tài khoản email này đã được sử dụng.", "danger");
            });
        });

        // --- PASSWORD RESET VIA OTP ---
        const btnSendForgotOtp = document.getElementById('btn-send-forgot-otp');
        const btnForgotSubmit = document.getElementById('btn-forgot-submit');
        const forgotEmail = document.getElementById('forgot-email');
        const forgotOtpCode = document.getElementById('forgot-otp-code');
        const forgotNewPwd = document.getElementById('forgot-new-pwd');
        const forgotOtpFields = document.getElementById('forgot-otp-fields');

        btnSendForgotOtp.addEventListener('click', () => {
            const email = forgotEmail.value.trim();
            if (!email) {
                showToast("Vui lòng nhập email khôi phục!", "danger");
                return;
            }
            showToast("Đang gửi mã khôi phục mật khẩu...", "info");
            btnSendForgotOtp.disabled = true;
            btnSendForgotOtp.innerText = "Đang gửi...";

            fetch('/api/method/ha_tang_do_thi.api.send_otp', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, purpose: 'forgot_password'})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "Lỗi gửi OTP"); });
                return res.json();
            })
            .then(data => {
                showToast("Mã khôi phục đã được gửi. Kiểm tra Email!", "success");
                forgotOtpFields.style.display = 'flex';
                forgotEmail.disabled = true;
                btnSendForgotOtp.innerText = "Đã gửi";
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Email không tồn tại hoặc tài khoản đang bị khóa.", "danger");
                btnSendForgotOtp.disabled = false;
                btnSendForgotOtp.innerText = "Gửi mã";
            });
        });

        btnForgotSubmit.addEventListener('click', () => {
            const email = forgotEmail.value.trim();
            const otp = forgotOtpCode.value.trim();
            const new_password = forgotNewPwd.value;

            if (!email || !otp || !new_password) {
                showToast("Vui lòng nhập đầy đủ tất cả thông tin!", "danger");
                return;
            }
            if (new_password.length < 6) {
                showToast("Mật khẩu mới tối thiểu từ 6 ký tự!", "danger");
                return;
            }

            showToast("Đang khôi phục mật khẩu...", "info");

            fetch('/api/method/ha_tang_do_thi.api.verify_otp_reset', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({email, otp, new_password})
            })
            .then(res => {
                if (!res.ok) return res.json().then(e => { throw new Error(e._server_messages ? JSON.parse(e._server_messages)[0] : "Khôi phục thất bại"); });
                return res.json();
            })
            .then(data => {
                showToast("Khôi phục mật khẩu thành công! Hãy đăng nhập lại.", "success");
                forgotEmail.value = "";
                forgotOtpCode.value = "";
                forgotNewPwd.value = "";
                forgotEmail.disabled = false;
                forgotOtpFields.style.display = 'none';
                btnSendForgotOtp.disabled = false;
                btnSendForgotOtp.innerText = "Gửi mã";
                document.getElementById('auth-mode-forgot').style.display = 'none';
                document.getElementById('auth-mode-login').style.display = 'flex';
            })
            .catch(err => {
                console.error(err);
                showToast(err.message || "Mã OTP xác thực sai hoặc đã hết hạn.", "danger");
            });
        });

        // --- DUAL TAB HANDLERS FOR ADMIN USER PANEL ---
        const btnAdminTabActive = document.getElementById('btn-admin-tab-active');
        const btnAdminTabPending = document.getElementById('btn-admin-tab-pending');
        const adminTabContentActive = document.getElementById('admin-tab-content-active');
        const adminTabContentPending = document.getElementById('admin-tab-content-pending');

        btnAdminTabActive.addEventListener('click', () => {
            btnAdminTabActive.classList.add('active');
            btnAdminTabPending.classList.remove('active');
            adminTabContentActive.style.display = 'block';
            adminTabContentPending.style.display = 'none';
            loadAdminUsers();
        });

        btnAdminTabPending.addEventListener('click', () => {
            btnAdminTabPending.classList.add('active');
            btnAdminTabActive.classList.remove('active');
            adminTabContentPending.style.display = 'block';
            adminTabContentActive.style.display = 'none';
            loadPendingRegistrations();
        });

        function loadPendingRegistrations() {
            const tbody = document.getElementById('admin-pending-rows');
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:30px;"><i class="fa-solid fa-spinner spinner"></i> Đang tải dữ liệu chờ duyệt...</td></tr>`;

            fetch('/api/method/ha_tang_do_thi.api.get_pending_registrations')
            .then(res => res.json())
            .then(data => {
                const users = data.message || [];
                document.getElementById('pending-reg-count').innerText = users.length;
                
                if (users.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:20px; color:var(--text-secondary);">Không có tài khoản nào đang chờ phê duyệt.</td></tr>`;
                    return;
                }

                let html = '';
                users.forEach(u => {
                    const timeStr = new Date(u.creation).toLocaleString('vi-VN');
                    html += `
                        <tr>
                            <td style="font-weight:600; color:white;">${u.email}</td>
                            <td>${u.first_name || u.name}</td>
                            <td><span style="font-size:11px; background:rgba(245,158,11,0.15); color:var(--warning); padding:3px 6px; border-radius:4px; font-weight:600;">${u.role}</span></td>
                            <td>${timeStr}</td>
                            <td style="text-align: center;">
                                <div style="display:flex; justify-content:center; gap:8px;">
                                    <button class="btn-submit" style="padding:4px 10px; font-size:11px; margin:0; background:var(--success);" onclick="approveRegistrationAction('${u.email}', 'approve')"><i class="fa-solid fa-check"></i> Duyệt</button>
                                    <button class="btn-cancel" style="padding:4px 10px; font-size:11px; margin:0; border-color:var(--danger); color:var(--danger);" onclick="approveRegistrationAction('${u.email}', 'reject')"><i class="fa-solid fa-xmark"></i> Từ chối</button>
                                </div>
                            </td>
                        </tr>
                    `;
                });
                tbody.innerHTML = html;
            })
            .catch(err => {
                console.error(err);
                tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:20px; color:var(--danger);">Lỗi tải danh sách yêu cầu duyệt.</td></tr>`;
            });
        }

        function approveRegistrationAction(email, action) {
            const actionText = action === 'approve' ? 'Phê duyệt' : 'Từ chối';
            if (!confirm(`Bạn chắc chắn muốn ${actionText} yêu cầu đăng ký của tài khoản ${email}?`)) return;

            showToast(`Đang thực hiện ${actionText.toLowerCase()}...`, "info");
            fetch('/api/method/ha_tang_do_thi.api.approve_registration', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({user_email: email, action})
            })
            .then(res => res.json())
            .then(data => {
                showToast(`${actionText} tài khoản thành công!`, "success");
                loadPendingRegistrations();
                updatePendingRegistrationCount();
            })
            .catch(err => {
                console.error(err);
                showToast(`Lỗi phê duyệt yêu cầu tài khoản.`, "danger");
            });
        }

        function updatePendingRegistrationCount() {
            fetch('/api/method/ha_tang_do_thi.api.get_pending_registrations')
            .then(res => res.json())
            .then(data => {
                const count = (data.message || []).length;
                document.getElementById('pending-reg-count').innerText = count;
            })
            .catch(err => console.error("Error updating pending registration count:", err));
        }

        // --- DYNAMIC ROLE VISUAL LAYOUTS ---
        function setupRoleVisuals() {
            const isManager = sessionRoles.includes("System Manager") || sessionRoles.includes("Smart City Manager");
            const isHousehold = sessionRoles.includes("Smart City Household");

            // Hide/Show controls
            document.getElementById('mode-switcher-container').style.display = isManager ? 'flex' : 'none';
            document.getElementById('btn-open-incidents').style.display = isManager ? 'flex' : 'none';
            document.getElementById('btn-open-admin').style.display = isManager ? 'flex' : 'none';
            document.getElementById('btn-open-stats').style.display = isManager ? 'block' : 'none';

            if (isManager) {
                updatePendingRegistrationCount();
            }

            if (isHousehold) {
                // Lock household view
                activeMode = 'household';
                document.getElementById('assets-list-card').style.display = 'none';
                document.getElementById('household-dashboard-card').style.display = 'block';
                document.getElementById('search-bar-block').style.display = 'none';
                
                // Load single household
                loadMyHousehold();
            } else {
                // Default urban load
                activeMode = 'urban';
                document.getElementById('assets-list-card').style.display = 'flex';
                document.getElementById('household-dashboard-card').style.display = 'none';
                document.getElementById('search-bar-block').style.display = 'flex';
                loadUrbanAssets();
            }
        }

        // --- HOUSEHOLD LOADER (FOR HOUSEHOLD USERS) ---
        function loadMyHousehold() {
            fetch('/api/method/ha_tang_do_thi.api.get_my_household')
            .then(res => res.json())
            .then(data => {
                const hh = data.message;
                if (!hh) {
                    showToast("Tài khoản của bạn chưa được liên kết với hộ dân nào.", "danger");
                    return;
                }
                
                // Center Map on Household
                map.setView([hh.latitude, hh.longitude], 17);
                
                // Add house green marker
                const customIcon = L.divIcon({
                    className: 'custom-marker',
                    html: '<div class="marker-pulse pulse-household"></div><div class="marker-pin marker-household"><i class="fa-solid fa-house-chimney"></i></div>',
                    iconSize: [28, 28],
                    iconAnchor: [14, 14]
                });
                
                const marker = L.marker([hh.latitude, hh.longitude], { 
                        icon: customIcon,
                        isHousehold: true,
                        elec: hh.electricity_kwh,
                        water: hh.water_m3
                    });
                    markerClusterGroup.addLayer(marker);
                marker.bindPopup(`
                    <div style="color:#0f172a; font-family:'Outfit',sans-serif; font-size:13px; font-weight:600; margin-bottom:4px;">
                        ${hh.household_head}
                    </div>
                    <div style="color:#16a34a; font-family:'Outfit',sans-serif; font-size:11px; margin-bottom:4px; font-weight:700;">
                        Tài khoản hộ gia đình liên kết
                    </div>
                    <div style="color:#64748b; font-family:'Outfit',sans-serif; font-size:11px;">
                        Hóa đơn điện nước: <strong>${hh.bill_status === 'Paid' ? 'Đã đóng' : 'Chưa đóng'}</strong>
                    </div>
                `).openPopup();
                
                // Update household widget details
                document.getElementById('hh-display-name').innerText = hh.household_head;
                document.getElementById('hh-elec-val').innerText = `${hh.electricity_kwh} kWh`;
                document.getElementById('hh-water-val').innerText = `${hh.water_m3} m³`;
                
                const alertEl = document.getElementById('hh-bill-alert');
                if (hh.bill_status === 'Paid') {
                    alertEl.className = "bill-alert bill-paid";
                    alertEl.innerHTML = "<span><i class='fa-solid fa-circle-check'></i> Hóa đơn tháng này đã thanh toán</span>";
                } else {
                    alertEl.className = "bill-alert bill-unpaid";
                    alertEl.innerHTML = `
                        <span><i class="fa-solid fa-circle-exclamation"></i> Chưa thanh toán: ${Math.round(hh.electricity_kwh*3000 + hh.water_m3*12000).toLocaleString('vi-VN')}đ</span>
                        <button class="btn-submit" style="padding: 6px 12px; font-size: 11px; flex-grow: 0; background:var(--danger); border-radius:8px;" id="btn-pay-mock">Thanh Toán</button>
                    `;
                }
            })
            .catch(err => {
                console.error(err);
                showToast("Lỗi đồng bộ dữ liệu hộ gia đình.", "danger");
            });
        }

        // --- PUBLIC ASSETS LOADER ---
        function loadUrbanAssets() {
            const container = document.getElementById('assets-list-container');
            document.getElementById('list-header-label').innerHTML = `<span>Hạ Tầng Công Cộng</span> <i class="fa-solid fa-city" style="font-size:12px;"></i>`;
            
            fetch('/api/method/ha_tang_do_thi.api.get_assets')
            .then(res => res.json())
            .then(data => {
                const assets = data.message || [];
                allAssets = assets;
                
                // Clear old markers
                markerClusterGroup.clearLayers();
                Object.values(mapMarkers).forEach(m => map.removeLayer(m));
                mapMarkers = {};
                
                if (assets.length === 0) {
                    container.innerHTML = `<div style="text-align: center; color: var(--text-secondary); padding: 20px;">Không có thiết bị hạ tầng.</div>`;
                    return;
                }
                
                let listHtml = '';
                assets.forEach(asset => {
                    let statusClass = 'status-good';
                    let markerColorClass = 'marker-good';
                    let pulseColorClass = 'pulse-good';
                    
                    if (asset.status === 'Cần bảo trì') {
                        statusClass = 'status-warn'; markerColorClass = 'marker-warn'; pulseColorClass = 'pulse-warn';
                    } else if (asset.status === 'Hỏng hóc') {
                        statusClass = 'status-bad'; markerColorClass = 'marker-bad'; pulseColorClass = 'pulse-bad';
                    }
                    
                    const customIcon = L.divIcon({
                        className: 'custom-marker',
                        html: `<div class="marker-pulse ${pulseColorClass}"></div><div class="marker-pin ${markerColorClass}">${getAssetIcon(asset.asset_type)}</div>`,
                        iconSize: [26, 26],
                        iconAnchor: [13, 26]
                    });
                    
                    const marker = L.marker([asset.latitude, asset.longitude], { 
                        icon: customIcon,
                        isHousehold: false,
                        assetType: asset.asset_type
                    });
                    markerClusterGroup.addLayer(marker);
                    marker.bindPopup(`
                        <div style="color:#0f172a; font-family:'Outfit',sans-serif; font-size:13px; font-weight:600; margin-bottom:4px;">
                            ${asset.asset_name}
                        </div>
                        <div style="color:#64748b; font-family:'Outfit',sans-serif; font-size:11px; margin-bottom:6px;">
                            ${asset.asset_type} (${asset.status})
                        </div>
                        <button onclick="selectAssetByName('${asset.name}')" style="background:#0ea5e9; border:none; border-radius:6px; color:white; padding:4px 8px; font-size:11px; font-weight:600; cursor:pointer; width:100%;">
                            Xem chi tiết
                        </button>
                    `);
                    
                    mapMarkers[asset.name] = marker;
                    
                    listHtml += `
                        <div class="asset-item" onclick="selectAssetByName('${asset.name}', true)">
                            <div class="asset-icon-circle ${statusClass}">
                                ${getAssetIcon(asset.asset_type)}
                            </div>
                            <div class="asset-info">
                                <div class="asset-title">${asset.asset_name}</div>
                                <div class="asset-sub">${asset.asset_type} • ${asset.status}</div>
                            </div>
                            <i class="fa-solid fa-chevron-right" style="color: var(--text-secondary); font-size: 11px;"></i>
                        </div>
                    `;
                });
                
                container.innerHTML = listHtml;
            })
            .catch(err => {
                console.error(err);
                showToast("Lỗi tải thông tin hạ tầng.", "danger");
            });
        }

        // --- HOUSEHOLD MANAGER LOADER ---
        function loadAllHouseholds() {
            const container = document.getElementById('assets-list-container');
            document.getElementById('list-header-label').innerHTML = `<span>Giám Sát 100 Hộ Dân</span> <i class="fa-solid fa-house-chimney" style="font-size:12px;"></i>`;
            
            fetch('/api/method/ha_tang_do_thi.api.get_households')
            .then(res => res.json())
            .then(data => {
                let hhs = data.message || [];
                if (window.currentBoundaryGeoJSON && typeof turf !== 'undefined') {
                    try {
                        const poly = turf.feature(window.currentBoundaryGeoJSON);
                        hhs = hhs.filter(a => {
                            if (!a.latitude || !a.longitude) return false;
                            const pt = turf.point([a.longitude, a.latitude]);
                            return turf.booleanPointInPolygon(pt, poly);
                        });
                    } catch(e) { console.error("Turf filter error:", e); }
                }
                allHouseholds = hhs;
                
                // Clear old markers
                markerClusterGroup.clearLayers();
                Object.values(mapMarkers).forEach(m => map.removeLayer(m));
                mapMarkers = {};
                
                if (hhs.length === 0) {
                    container.innerHTML = `<div style="text-align: center; color: var(--text-secondary); padding: 20px;">Chưa có hộ dân nào.</div>`;
                    return;
                }
                
                let listHtml = '';
                hhs.forEach(hh => {
                    const statusClass = hh.bill_status === 'Paid' ? 'status-good' : 'status-bad';
                    
                    const customIcon = L.divIcon({
                        className: 'custom-marker',
                        html: '<div class="marker-pulse pulse-household"></div><div class="marker-pin marker-household"><i class="fa-solid fa-house-chimney"></i></div>',
                        iconSize: [26, 26],
                        iconAnchor: [13, 26]
                    });
                    
                    const marker = L.marker([hh.latitude, hh.longitude], { 
                        icon: customIcon,
                        isHousehold: true,
                        elec: hh.electricity_kwh,
                        water: hh.water_m3
                    });
                    markerClusterGroup.addLayer(marker);
                    marker.bindPopup(`
                        <div style="color:#0f172a; font-family:'Outfit',sans-serif; font-size:13px; font-weight:600; margin-bottom:4px;">
                            ${hh.household_head}
                        </div>
                        <div style="color:#64748b; font-family:'Outfit',sans-serif; font-size:11px; margin-bottom:6px;">
                            Điện: ${hh.electricity_kwh} kWh | Nước: ${hh.water_m3} m³
                        </div>
                        <button onclick="selectHouseholdByName('${hh.name}')" style="background:#16a34a; border:none; border-radius:6px; color:white; padding:4px 8px; font-size:11px; font-weight:600; cursor:pointer; width:100%;">
                            Xem hóa đơn
                        </button>
                    `);
                    
                    mapMarkers[hh.name] = marker;
                    
                    listHtml += `
                        <div class="asset-item" onclick="selectHouseholdByName('${hh.name}', true)">
                            <div class="asset-icon-circle ${statusClass}">
                                <i class="fa-solid fa-house-chimney"></i>
                            </div>
                            <div class="asset-info">
                                <div class="asset-title">${hh.household_head}</div>
                                <div class="asset-sub">Điện: ${hh.electricity_kwh} kWh • HĐ: ${hh.bill_status === 'Paid' ? 'Đã đóng' : 'Chưa đóng'}</div>
                            </div>
                            <i class="fa-solid fa-chevron-right" style="color: var(--text-secondary); font-size: 11px;"></i>
                        </div>
                    `;
                });
                
                container.innerHTML = listHtml;
            })
            .catch(err => {
                console.error(err);
                showToast("Lỗi tải thông tin hộ gia đình.", "danger");
            });
        }

        // --- PANEL DETAILS SELECTORS ---
        function selectAssetByName(name, focusMap = false) {
            const asset = allAssets.find(a => a.name === name);
            if (!asset) return;
            selectedAsset = asset;
            
            if (focusMap) {
                const marker = mapMarkers[name];
                if (marker) {
                    markerClusterGroup.zoomToShowLayer(marker, function() {
                        map.setView([asset.latitude, asset.longitude], 17);
                        marker.openPopup();
                    });
                }
            }
            
            let inspectDate = "Chưa kiểm tra";
            if (asset.last_inspected) {
                inspectDate = new Date(asset.last_inspected).toLocaleString('vi-VN');
            }
            
            document.getElementById('detail-name').innerText = asset.asset_name;
            document.getElementById('detail-type').innerHTML = `${getAssetIcon(asset.asset_type)} ${asset.asset_type}`;
            
            let statusText = `<span style="color: var(--success); font-weight:600;">${asset.status}</span>`;
            if (asset.status === 'Cần bảo trì') statusText = `<span style="color: var(--warning); font-weight:600;">${asset.status}</span>`;
            if (asset.status === 'Hỏng hóc') statusText = `<span style="color: var(--danger); font-weight:600;">${asset.status}</span>`;
            document.getElementById('detail-status').innerHTML = statusText;
            
            document.getElementById('detail-address').innerText = asset.address || "Liên Chiểu, Đà Nẵng";
            document.getElementById('detail-inspected').innerText = inspectDate;
            document.getElementById('detail-coords').innerHTML = `Lat: <strong>${asset.latitude.toFixed(5)}</strong>, Lng: <strong>${asset.longitude.toFixed(5)}</strong>`;
            
            // Toggle panels & button visibility
            document.getElementById('detail-household-utilities').style.display = 'none';
            document.getElementById('detail-inspected-row').style.display = 'block';
            document.getElementById('btn-add-asset-modal').style.display = 'none';
            document.getElementById('go-to-report-btn').style.display = 'block';
            
            document.getElementById('assets-list-card').style.display = 'none';
            document.getElementById('asset-detail-card').style.display = 'flex';
        }

        function selectHouseholdByName(name, focusMap = false) {
            const hh = allHouseholds.find(h => h.name === name);
            if (!hh) return;
            
            selectedAsset = hh; // map reference
            
            if (focusMap) {
                const marker = mapMarkers[name];
                if (marker) {
                    markerClusterGroup.zoomToShowLayer(marker, function() {
                        map.setView([hh.latitude, hh.longitude], 17);
                        marker.openPopup();
                    });
                }
            }
            
            document.getElementById('detail-name').innerText = hh.household_head;
            document.getElementById('detail-type').innerHTML = `<i class="fa-solid fa-house-chimney"></i> Hộ Dân Kỹ Thuật Số`;
            
            const billText = hh.bill_status === 'Paid' 
                ? '<span style="color: var(--success); font-weight:600;"><i class="fa-solid fa-circle-check"></i> Đã thanh toán hóa đơn</span>'
                : '<span style="color: var(--danger); font-weight:600;"><i class="fa-solid fa-circle-exclamation"></i> Hóa đơn chưa thanh toán</span>';
            document.getElementById('detail-status').innerHTML = billText;
            
            document.getElementById('detail-address').innerText = hh.address || "Đà Nẵng";
            document.getElementById('detail-coords').innerHTML = `Lat: <strong>${hh.latitude.toFixed(5)}</strong>, Lng: <strong>${hh.longitude.toFixed(5)}</strong>`;
            
            // Populate utility fields
            document.getElementById('detail-hh-elec').innerText = `${hh.electricity_kwh} kWh`;
            document.getElementById('detail-hh-water').innerText = `${hh.water_m3} m³`;
            document.getElementById('detail-hh-contact').innerText = `Liên hệ: ${hh.contact_phone} | Tài khoản: ${hh.user}`;
            
            // Toggle panels
            document.getElementById('detail-household-utilities').style.display = 'flex';
            document.getElementById('detail-inspected-row').style.display = 'none';
            document.getElementById('btn-add-asset-modal').style.display = 'none';
            document.getElementById('go-to-report-btn').style.display = 'none';
            
            document.getElementById('assets-list-card').style.display = 'none';
            document.getElementById('asset-detail-card').style.display = 'flex';
        }

        // --- BACK TO LISTS ---
        document.getElementById('back-to-list-btn').addEventListener('click', () => {
            selectedAsset = null;
            document.getElementById('assets-list-card').style.display = 'flex';
            document.getElementById('asset-detail-card').style.display = 'none';
        });

        // --- MODE TOGGLER (FOR MANAGERS) ---
        const btnModeUrban = document.getElementById('btn-mode-urban');
        const btnModeHousehold = document.getElementById('btn-mode-household');

        btnModeUrban.addEventListener('click', () => {
            activeMode = 'urban';
            btnModeUrban.classList.add('active');
            btnModeHousehold.classList.remove('active');
            document.getElementById('assets-list-card').style.display = 'flex';
            document.getElementById('asset-detail-card').style.display = 'none';
            loadUrbanAssets();
        });

        btnModeHousehold.addEventListener('click', () => {
            activeMode = 'household';
            btnModeHousehold.classList.add('active');
            btnModeUrban.classList.remove('active');
            document.getElementById('assets-list-card').style.display = 'flex';
            document.getElementById('asset-detail-card').style.display = 'none';
            loadAllHouseholds();
        });

        // --- MODAL: STATS DIALOG ---
        setupModal('btn-open-stats', 'stats-modal', 'close-stats-modal', () => {
            const barsContainer = document.getElementById('stats-bars-container');
            barsContainer.innerHTML = `<div style="text-align:center; padding:20px;"><i class="fa-solid fa-spinner spinner"></i> Đang tổng hợp biểu đồ điện nước...</div>`;
            
            fetch('/api/method/ha_tang_do_thi.api.get_utility_statistics')
            .then(res => res.json())
            .then(data => {
                const stats = data.message || [];
                let html = '';
                
                stats.forEach(s => {
                    const elecWidth = Math.min(100, (s.avg_electricity / 400) * 100);
                    const waterWidth = Math.min(100, (s.avg_water / 30) * 100);
                    
                    html += `
                        <div class="stats-street-row">
                            <div class="stats-label-bar">
                                <span>Đ. ${s.district} (${s.count} hộ dân)</span>
                                <span>⚡ ${s.avg_electricity} kWh | 💧 ${s.avg_water} m³</span>
                            </div>
                            <div class="progress-bar-container">
                                <div class="progress-fill electricity" style="width: ${elecWidth}%"></div>
                            </div>
                            <div class="progress-bar-container" style="margin-top:4px;">
                                <div class="progress-fill water" style="width: ${waterWidth}%"></div>
                            </div>
                        </div>
                    `;
                });
                barsContainer.innerHTML = html;
            });
        });

        // --- MODAL: INCIDENTS MANAGEMENT & AI ---
        const geminiToggle = document.getElementById('gemini-toggle-switch');

        setupModal('btn-open-incidents', 'incidents-modal', 'close-incidents-modal', () => {
            // Load Gemini current state
            fetch('/api/method/ha_tang_do_thi.api.get_gemini_status')
            .then(res => res.json())
            .then(data => {
                geminiToggle.checked = data.message.gemini_enabled;
            });
            
            loadIncidentQueue();
        });

        geminiToggle.addEventListener('change', () => {
            const enabled = geminiToggle.checked;
            fetch('/api/method/ha_tang_do_thi.api.toggle_gemini_ai', {
                method: 'POST',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({enabled})
            })
            .then(res => res.json())
            .then(data => {
                showToast(`Đã ${enabled ? 'KÍCH HOẠT' : 'TẮT'} cơ chế duyệt AI tự động thành công!`, "success");
            });
        });

        function loadIncidentQueue() {
            const container = document.getElementById('incident-queue-container');
            container.innerHTML = `<div style="text-align:center; padding:20px;"><i class="fa-solid fa-spinner spinner"></i> Đang tải hàng đợi phản ánh...</div>`;
            
            fetch('/api/method/ha_tang_do_thi.api.get_pending_incidents')
            .then(res => res.json())
            .then(data => {
                const incidents = data.message || [];
                if (incidents.length === 0) {
                    container.innerHTML = `<div style="text-align:center; color:var(--text-secondary); padding:20px;">Hàng đợi phản ánh đang trống.</div>`;
                    return;
                }
                
                let html = '';
                incidents.forEach(inc => {
                    const timeStr = new Date(inc.report_time).toLocaleString('vi-VN');
                    let statusLabel = `<span style="color:var(--warning);"><i class="fa-solid fa-circle-notch spinner"></i> Chờ duyệt</span>`;
                    if (inc.status === 'Đang sửa chữa' || inc.status === 'Đang xử lý') statusLabel = `<span style="color:var(--accent-glow);"><i class="fa-solid fa-wrench"></i> Đang xử lý</span>`;
                    if (inc.status === 'Đã xử lý' || inc.status === 'Đã hoàn thành') statusLabel = `<span style="color:var(--success);"><i class="fa-solid fa-circle-check"></i> Đã xử lý</span>`;

                    let aiLabel = `<span style="background:rgba(255,255,255,0.05); color:var(--text-secondary); padding:3px 8px; border-radius:6px; font-size:10px;">Chưa phân tích</span>`;
                    if (inc.ai_analysis_status === 'Hoàn thành') {
                        aiLabel = inc.ai_is_broken
                            ? `<span style="background:rgba(239,68,68,0.15); color:var(--danger); padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700;">AI: Phát Hiện Hỏng Hóc</span>`
                            : `<span style="background:rgba(16,185,129,0.15); color:var(--success); padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700;">AI: Bình thường</span>`;
                    }

                    let imageMarkup = '';
                    if (inc.image) {
                        imageMarkup = `
                            <div style="flex-shrink:0; width:80px; height:80px; border-radius:8px; overflow:hidden; border:1px solid rgba(255,255,255,0.08);">
                                <img src="${inc.image}" style="width:100%; height:100%; object-fit:cover;" onclick="window.open('${inc.image}')" title="Xem ảnh đầy đủ" style="cursor:zoom-in;">
                            </div>
                        `;
                    }

                    let categoryBadge = `<span style="background:rgba(14,165,233,0.15); color:#38bdf8; padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700; margin-right:8px;">Sự Cố Hạ Tầng</span>`;
                    let targetText = `Hạ tầng: <strong>${inc.asset || 'N/A'}</strong>`;
                    if (inc.is_household_incident || inc.household) {
                        categoryBadge = `<span style="background:rgba(16,185,129,0.15); color:#4ade80; padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700; margin-right:8px;">Sự Cố Hộ Dân</span>`;
                        targetText = `Hộ dân: <strong>${inc.household || 'N/A'}</strong>`;
                    }

                    html += `
                        <div class="incident-queue-item">
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <div style="font-weight:700; color:white; display:flex; align-items:center;">${categoryBadge} Biên bản: ${inc.name}</div>
                                <div style="font-size:12px;">${statusLabel}</div>
                            </div>
                            <div style="display:flex; gap:12px; font-size:13px;">
                                ${imageMarkup}
                                <div style="flex-grow:1; display:flex; flex-direction:column; gap:4px;">
                                    <div>${targetText} | Người báo cáo: <strong>${inc.reported_by}</strong></div>
                                    <div style="color:var(--text-secondary); font-style:italic;">Mô tả: "${inc.description}"</div>
                                    <div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">Thời gian phản ánh: ${timeStr}</div>
                                    <div style="margin-top:4px;">${aiLabel} <span style="font-size:11px; color:var(--text-secondary); margin-left:6px;">${inc.ai_reason || ''}</span></div>
                                </div>
                            </div>
                            ${inc.status === 'Chờ xử lý' || inc.status === 'Đang sửa chữa' || inc.status === 'Đang xử lý' ? `
                                <div style="display:flex; justify-content:flex-end; gap:8px; border-top:1px solid rgba(255,255,255,0.03); padding-top:10px;">
                                    <button class="btn-cancel" style="padding:6px 12px; font-size:11px;" onclick="approveIncidentAction('${inc.name}', 'Đang sửa chữa')">
                                        Tiếp nhận Sửa chữa
                                    </button>
                                    <button class="btn-submit" style="padding:6px 12px; font-size:11px; flex-grow:0; background:var(--success);" onclick="approveIncidentAction('${inc.name}', 'Đã xử lý')">
                                        Xác nhận Hoàn thành
                                    </button>
                                </div>
                            ` : ''}
                        </div>
                    `;
                });
                container.innerHTML = html;
            });
        }

        function approveIncidentAction(name, action) {
            showToast("Đang thực thi phê duyệt sự cố...", "info");
            fetch('/api/method/ha_tang_do_thi.api.approve_incident', {
                method: 'POST',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({incident_name: name, action: action})
            })
            .then(res => res.json())
            .then(data => {
                showToast(`Phê duyệt biên bản sự cố thành công!`, "success");
                loadIncidentQueue();
                if (activeMode === 'urban') loadUrbanAssets();
            });
        }

        // --- MODAL: ADMIN USER PERMISSIONS MANAGER ---
        setupModal('btn-open-admin', 'admin-modal', 'close-admin-modal', () => {
            loadAdminUsers();
        });

        function loadAdminUsers() {
            const tbody = document.getElementById('admin-user-rows');
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:30px;"><i class="fa-solid fa-spinner spinner"></i> Đang tải dữ liệu nhân viên đô thị & hộ dân...</td></tr>`;
            
            fetch('/api/method/ha_tang_do_thi.api.get_all_users')
            .then(res => res.json())
            .then(data => {
                const users = data.message || [];
                let html = '';
                
                users.forEach(u => {
                    const rolesText = u.roles.filter(r => r.startsWith("Smart City")).join(", ") || "User mặc định";
                    
                    const statusText = u.enabled === 1
                        ? `<span style="color:var(--success); font-weight:700;"><i class="fa-solid fa-circle"></i> Đang hoạt động</span>`
                        : `<span style="color:var(--danger); font-weight:700;"><i class="fa-solid fa-circle"></i> Bị khóa</span>`;

                    html += `
                        <tr>
                            <td style="font-weight:600; color:white;">${u.email}</td>
                            <td>${u.first_name || u.name}</td>
                            <td><span style="font-size:11px; background:rgba(255,255,255,0.05); padding:3px 6px; border-radius:4px;">${rolesText}</span></td>
                            <td>${statusText}</td>
                            <td style="text-align: center;">
                                <div style="display:flex; justify-content:center; gap:8px;">
                                    <select style="background:#0a0f1e; border:1px solid rgba(255,255,255,0.1); border-radius:6px; color:white; padding:4px 6px; font-size:11px;" onchange="changeUserRole('${u.email}', this.value)">
                                        <option value="">Thay vai trò...</option>
                                        <option value="Smart City Manager">Manager</option>
                                        <option value="Smart City Household">Household</option>
                                        <option value="Smart City Technician">Technician</option>
                                        <option value="Smart City User">User</option>
                                    </select>
                                    ${u.enabled === 1 ? `
                                        <button class="btn-cancel" style="padding:4px 8px; font-size:11px; margin:0;" onclick="updateUserStatus('${u.email}', 'freeze')">Khóa</button>
                                    ` : `
                                        <button class="btn-submit" style="padding:4px 8px; font-size:11px; margin:0; background:var(--success);" onclick="updateUserStatus('${u.email}', 'unfreeze')">Kích hoạt</button>
                                    `}
                                    <button class="btn-submit" style="padding:4px 8px; font-size:11px; margin:0; background:var(--danger);" onclick="updateUserStatus('${u.email}', 'delete')"><i class="fa-solid fa-trash-can"></i></button>
                                </div>
                            </td>
                        </tr>
                    `;
                });
                tbody.innerHTML = html;
            });
        }

        function changeUserRole(email, role) {
            if (!role) return;
            showToast("Đang cập nhật vai trò người dùng...", "info");
            fetch('/api/method/ha_tang_do_thi.api.update_user_status', {
                method: 'POST',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({user_email: email, action: 'change_role', new_role: role})
            })
            .then(res => res.json())
            .then(data => {
                showToast("Cập nhật phân quyền vai trò thành công!", "success");
                loadAdminUsers();
            });
        }

        function updateUserStatus(email, action) {
            const confirmed = action === 'delete' ? confirm(`Bạn chắc chắn muốn xóa vĩnh viễn tài khoản ${email}?`) : true;
            if (!confirmed) return;
            
            showToast("Đang cập nhật trạng thái người dùng...", "info");
            fetch('/api/method/ha_tang_do_thi.api.update_user_status', {
                method: 'POST',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({user_email: email, action: action})
            })
            .then(res => res.json())
            .then(data => {
                showToast("Thao tác tài khoản người dùng thành công!", "success");
                loadAdminUsers();
            });
        }

        // --- MAP CLICK PIN & REGISTER NEW ASSET DIALOG ---
        const addAssetModal = document.getElementById('add-asset-modal');
        const btnAddAssetModal = document.getElementById('btn-add-asset-modal');
        const addAssetForm = document.getElementById('add-asset-form');

        btnAddAssetModal.addEventListener('click', () => {
            if (!selectedAsset || selectedAsset.name !== 'new_asset_pin') return;
            
            document.getElementById('new-asset-lat').value = selectedAsset.latitude.toFixed(6);
            document.getElementById('new-asset-lng').value = selectedAsset.longitude.toFixed(6);
            document.getElementById('new-asset-address').value = selectedAsset.address;
            document.getElementById('new-asset-name').value = '';
            
            addAssetModal.style.display = 'flex';
        });

        document.getElementById('close-add-asset-modal').addEventListener('click', () => addAssetModal.style.display = 'none');
        document.getElementById('btn-cancel-add-asset').addEventListener('click', () => addAssetModal.style.display = 'none');

        addAssetForm.addEventListener('submit', () => {
            const name = document.getElementById('new-asset-name').value.trim();
            const type = document.getElementById('new-asset-type').value;
            const address = document.getElementById('new-asset-address').value.trim();
            const lat = document.getElementById('new-asset-lat').value;
            const lng = document.getElementById('new-asset-lng').value;
            const status = document.getElementById('new-asset-status').value;
            
            if (!name || !address) return;
            
            showToast("Đang đăng ký thiết bị hạ tầng mới...", "info");
            
            fetch('/api/method/ha_tang_do_thi.api.add_asset', {
                method: 'POST',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({
                    asset_name: name,
                    asset_type: type,
                    latitude: lat,
                    longitude: lng,
                    status: status,
                    address: address
                })
            })
            .then(res => res.json())
            .then(data => {
                showToast("Đăng ký thiết bị hạ tầng đô thị thành công!", "success");
                addAssetModal.style.display = 'none';
                
                // Clear pin
                if (activeMarker) {
                    map.removeLayer(activeMarker);
                    activeMarker = null;
                }
                
                document.getElementById('assets-list-card').style.display = 'flex';
                document.getElementById('asset-detail-card').style.display = 'none';
                
                loadUrbanAssets();
            })
            .catch(err => {
                console.error(err);
                showToast("Lỗi khi thêm hạ tầng.", "danger");
            });
        });

        // Click event on Map to set pin
        function fetchAddress(lat, lng) {
            const addrValEl = document.getElementById('detail-address');
            const coordsValEl = document.getElementById('detail-coords');
            
            coordsValEl.innerHTML = `Lat: <strong>${lat.toFixed(5)}</strong>, Lng: <strong>${lng.toFixed(5)}</strong>`;
            addrValEl.innerHTML = `<i class="fa-solid fa-spinner spinner"></i> Đang phân tích tọa độ...`;

            fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`, {
                headers: {'Accept-Language': 'vi,en;q=0.9'}
            })
            .then(res => {
                if (!res.ok) throw new Error("Nominatim API Connection Failed");
                return res.json();
            })
            .then(data => {
                const displayName = data.display_name || "Vị trí không có địa chỉ cụ thể.";
                
                if (activeMarker) {
                    const cleanName = data.address.road || data.address.suburb || data.address.city || "Vị trí được ghim";
                    activeMarker.bindPopup(`
                        <div style="color:#0f172a; font-family:'Outfit',sans-serif; font-size:13px; font-weight:600; margin-bottom:4px;">
                            ${cleanName}
                        </div>
                        <div style="color:#64748b; font-family:'Outfit',sans-serif; font-size:11px;">
                            Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}
                        </div>
                    `).openPopup();
                }
                
                selectedAsset = {
                    name: "new_asset_pin",
                    asset_name: "Điểm ghim mới trên bản đồ",
                    asset_type: "Khác",
                    status: "Hoạt động tốt",
                    address: displayName,
                    latitude: lat,
                    longitude: lng,
                    last_inspected: null
                };
                
                document.getElementById('detail-name').innerText = selectedAsset.asset_name;
                document.getElementById('detail-type').innerHTML = `<i class="fa-solid fa-location-dot"></i> Trực tiếp ghim`;
                document.getElementById('detail-status').innerHTML = `<span style="color: var(--success); font-weight:600;">Đang ghim vị trí</span>`;
                document.getElementById('detail-address').innerText = displayName;
                document.getElementById('detail-inspected').innerText = "Chưa thiết lập";
                document.getElementById('detail-coords').innerHTML = `Lat: <strong>${lat.toFixed(5)}</strong>, Lng: <strong>${lng.toFixed(5)}</strong>`;
                
                // Show register asset button if manager/admin
                const isManager = sessionRoles.includes("System Manager") || sessionRoles.includes("Smart City Manager");
                document.getElementById('btn-add-asset-modal').style.display = (isManager && activeMode === 'urban') ? 'block' : 'none';
                document.getElementById('go-to-report-btn').style.display = activeMode === 'urban' ? 'block' : 'none';
                
                document.getElementById('detail-household-utilities').style.display = 'none';
                document.getElementById('detail-inspected-row').style.display = 'block';
                
                document.getElementById('assets-list-card').style.display = 'none';
                document.getElementById('asset-detail-card').style.display = 'flex';
                document.getElementById('report-form-card').style.display = 'none';

                showToast("Đã phân tích vị trí ghim tự do!", "success");
            })
            .catch(err => {
                addrValEl.innerText = "Lỗi khi lấy thông tin địa chỉ từ Nominatim.";
                showToast("Không thể tải thông tin địa chỉ.", "danger");
                console.error(err);
            });
        }

        map.on('click', function(e) {
            // Block click pins for household users
            if (sessionRoles.includes("Smart City Household")) return;

            const lat = e.latlng.lat;
            const lng = e.latlng.lng;

            const customIcon = L.divIcon({
                className: 'custom-marker',
                html: '<div class="marker-pulse pulse-good"></div><div class="marker-pin marker-good"><i class="fa-solid fa-map-pin"></i></div>',
                iconSize: [26, 26],
                iconAnchor: [13, 26]
            });

            if (activeMarker) {
                activeMarker.setLatLng(e.latlng);
            } else {
                activeMarker = L.marker(e.latlng, { icon: customIcon }).addTo(map);
            }
            
            fetchAddress(lat, lng);
        });

        // --- HOUSEHOLD REPORT TRIGGER ---
        document.getElementById('btn-report-household').addEventListener('click', function() {
            isReportingHouseholdIncident = true;
            
            document.getElementById('report-asset-name').innerHTML = `<i class="fa-solid fa-house-chimney"></i> Báo Cáo Sự Cố Hộ Gia Đình`;
            document.getElementById('report-user').value = sessionUser || "Chủ hộ";
            document.getElementById('report-desc').value = "";
            document.getElementById('report-image').value = null;
            document.getElementById('file-upload-info').innerHTML = `
                <i class="fa-solid fa-cloud-arrow-up"></i>
                <span>Tải ảnh lên (PNG/JPG)</span>
            `;
            document.getElementById('image-preview-container').style.display = 'none';
            document.getElementById('image-preview').src = "";
            document.getElementById('report-ai-card').style.display = 'none';
            
            selectedBase64Image = null;
            selectedImageFilename = null;
            
            document.getElementById('household-dashboard-card').style.display = 'none';
            document.getElementById('report-form-card').style.display = 'flex';
        });

        // --- INCIDENT REPORT FORM ---
        document.getElementById('go-to-report-btn').addEventListener('click', function() {
            if (!selectedAsset) return;
            isReportingHouseholdIncident = false;
            
            document.getElementById('report-asset-name').innerHTML = `${getAssetIcon(selectedAsset.asset_type)} ${selectedAsset.asset_name}`;
            document.getElementById('report-user').value = sessionUser || "Người dân";
            document.getElementById('report-desc').value = "";
            document.getElementById('report-image').value = null;
            document.getElementById('file-upload-info').innerHTML = `
                <i class="fa-solid fa-cloud-arrow-up"></i>
                <span>Tải ảnh lên (PNG/JPG)</span>
            `;
            document.getElementById('image-preview-container').style.display = 'none';
            document.getElementById('image-preview').src = "";
            document.getElementById('report-ai-card').style.display = 'none';
            
            selectedBase64Image = null;
            selectedImageFilename = null;
            
            document.getElementById('assets-list-card').style.display = 'none';
            document.getElementById('asset-detail-card').style.display = 'none';
            document.getElementById('report-form-card').style.display = 'flex';
        });

        document.getElementById('cancel-report-btn').addEventListener('click', function() {
            if (isReportingHouseholdIncident) {
                document.getElementById('household-dashboard-card').style.display = 'block';
                document.getElementById('report-form-card').style.display = 'none';
                isReportingHouseholdIncident = false;
            } else if (selectedAsset) {
                if (selectedAsset.name === 'new_asset_pin' || selectedAsset.name === 'search_asset_pin') {
                    document.getElementById('assets-list-card').style.display = 'flex';
                    document.getElementById('asset-detail-card').style.display = 'none';
                    document.getElementById('report-form-card').style.display = 'none';
                } else {
                    selectAssetByName(selectedAsset.name);
                }
            } else {
                document.getElementById('assets-list-card').style.display = 'flex';
                document.getElementById('asset-detail-card').style.display = 'none';
                document.getElementById('report-form-card').style.display = 'none';
            }
        });

        document.getElementById('report-image').addEventListener('change', function(e) {
            const file = e.target.files[0];
            if (!file) return;
            
            selectedImageFilename = file.name;
            document.getElementById('file-upload-info').innerHTML = `
                <i class="fa-solid fa-file-image" style="color: var(--success);"></i>
                <span style="font-weight:600; color:var(--success);">${file.name}</span>
            `;
            
            const reader = new FileReader();
            reader.onload = function(evt) {
                const result = evt.target.result;
                document.getElementById('image-preview').src = result;
                document.getElementById('image-preview-container').style.display = 'block';
                selectedBase64Image = result.split(',')[1];
            };
            reader.readAsDataURL(file);
        });

        document.getElementById('submit-report-btn').addEventListener('click', function() {
            const desc = document.getElementById('report-desc').value.trim();
            const user = document.getElementById('report-user').value.trim();
            
            if (!desc) {
                showToast("Vui lòng nhập mô tả sự cố!", "danger");
                return;
            }
            
            const loaderOverlay = document.getElementById('loader-overlay');
            loaderOverlay.classList.add('active');
            
            const payload = {};
            if (selectedBase64Image) {
                payload.image_base64 = selectedBase64Image;
                payload.image_filename = selectedImageFilename;
            }
            
            if (isReportingHouseholdIncident) {
                payload.description = desc;
                
                fetch('/api/method/ha_tang_do_thi.api.report_household_incident', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(payload)
                })
                .then(res => {
                    if (!res.ok) throw new Error("Gửi báo cáo sự cố hộ gia đình thất bại.");
                    return res.json();
                })
                .then(data => {
                    loaderOverlay.classList.remove('active');
                    const result = data.message || {};
                    const aiCard = document.getElementById('report-ai-card');
                    const aiTitle = document.getElementById('report-ai-title');
                    const aiDesc = document.getElementById('report-ai-desc');
                    
                    aiCard.style.display = 'flex';
                    
                    if (result.ai_analysis_status === 'Hoàn thành') {
                        if (result.ai_is_broken) {
                            aiTitle.className = "ai-result-title ai-broken";
                            aiTitle.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> AI PHÁT HIỆN SỰ CỐ HỘ GIA ĐÌNH!';
                            aiDesc.innerHTML = `<strong>Đánh giá của AI Gemini:</strong> ${result.ai_reason}<br><em style="font-size:11px; color:var(--text-secondary);">Trạng thái: Sự cố đã được tiếp nhận và chuyển giao kỹ thuật viên xử lý khẩn cấp.</em>`;
                            showToast("AI phát hiện sự cố hộ gia đình! Đã tự động tạo yêu cầu sửa chữa.", "danger");
                        } else {
                            aiTitle.className = "ai-result-title ai-normal";
                            aiTitle.innerHTML = '<i class="fa-solid fa-circle-check"></i> AI XÁC NHẬN BÌNH THƯỜNG';
                            aiDesc.innerHTML = `<strong>Đánh giá của AI Gemini:</strong> ${result.ai_reason}`;
                            showToast("Báo cáo sự cố thành công. AI đánh giá hộ gia đình bình thường.", "success");
                        }
                    } else {
                        aiTitle.className = "ai-result-title ai-broken";
                        aiTitle.innerHTML = '<i class="fa-solid fa-robot"></i> AI BÀN GIAO PHÊ DUYỆT THỦ CÔNG';
                        aiDesc.innerHTML = `<strong>Đánh giá:</strong> ${result.ai_reason || "Cơ chế phân tích tự động tạm dừng hoặc thiếu dữ liệu."}<br><em style="font-size:11px; color:var(--text-secondary);">Yêu cầu hỗ trợ đã được lưu vào hệ thống chờ BQL phân công kỹ thuật viên.</em>`;
                        showToast("Đã gửi yêu cầu hỗ trợ! Đang chờ phê duyệt.", "warning");
                    }
                })
                .catch(err => {
                    loaderOverlay.classList.remove('active');
                    console.error(err);
                    showToast("Lỗi khi kết nối hệ thống báo cáo sự cố hộ gia đình.", "danger");
                });
            } else {
                payload.asset = selectedAsset.name;
                payload.description = desc;
                payload.reported_by = user;
                
                fetch('/api/method/ha_tang_do_thi.api.report_incident', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify(payload)
                })
                .then(res => {
                    if (!res.ok) throw new Error("Gửi sự cố thất bại.");
                    return res.json();
                })
                .then(data => {
                    loaderOverlay.classList.remove('active');
                    const result = data.message || {};
                    
                    const aiCard = document.getElementById('report-ai-card');
                    const aiTitle = document.getElementById('report-ai-title');
                    const aiDesc = document.getElementById('report-ai-desc');
                    
                    aiCard.style.display = 'flex';
                    
                    if (result.ai_analysis_status === 'Hoàn thành') {
                        if (result.ai_is_broken) {
                            aiTitle.className = "ai-result-title ai-broken";
                            aiTitle.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> AI PHÁT HIỆN SỰ CỐ HỎNG HÓC!';
                            aiDesc.innerHTML = `<strong>Đánh giá của AI Gemini:</strong> ${result.ai_reason}<br><em style="font-size:11px; color:var(--text-secondary);">Trạng thái: Đã tự động kích hoạt chế độ "Đang sửa chữa" và chuyển giao bộ phận kỹ thuật đô thị khắc phục.</em>`;
                            showToast("AI phát hiện sự cố hỏng hóc! Lịch bảo trì kỹ thuật đã được đặt tự động.", "danger");
                        } else {
                            aiTitle.className = "ai-result-title ai-normal";
                            aiTitle.innerHTML = '<i class="fa-solid fa-circle-check"></i> AI XÁC NHẬN BÌNH THƯỜNG';
                            aiDesc.innerHTML = `<strong>Đánh giá của AI Gemini:</strong> ${result.ai_reason}`;
                            showToast("Báo cáo sự cố thành công. AI đánh giá thiết bị bình thường.", "success");
                        }
                    } else {
                        aiTitle.className = "ai-result-title ai-broken";
                        aiTitle.innerHTML = '<i class="fa-solid fa-robot"></i> AI BÀN GIAO PHÊ DUYỆT THỦ CÔNG';
                        aiDesc.innerHTML = `<strong>Lý do:</strong> ${result.ai_reason || "Cơ chế phân tích tự động tạm dừng hoặc thiếu dữ liệu."}<br><em style="font-size:11px; color:var(--text-secondary);">Biên bản sự cố được bảo lưu và xếp vào hàng đợi chờ nhân sự duyệt thủ công trực tiếp.</em>`;
                        showToast("Báo cáo đã lưu vào hệ thống chờ ban quản lý phê duyệt thủ công.", "warning");
                    }
                    
                    loadUrbanAssets();
                })
                .catch(err => {
                    loaderOverlay.classList.remove('active');
                    console.error(err);
                    showToast("Lỗi khi kết nối hệ thống báo cáo.", "danger");
                });
            }
        });

        // --- SEARCH ENGINE ---
        const searchInput = document.getElementById('search-input');
        const searchBtn = document.getElementById('search-btn');
        const searchIcon = document.getElementById('search-icon');

        function executeSearch() {
            const query = searchInput.value.trim();
            if (!query) {
                showToast("Nhập địa danh hoặc thiết bị cần tìm kiếm!", "danger");
                return;
            }

            searchIcon.className = "fa-solid fa-spinner spinner";
            showToast(`Đang rà soát bản đồ cho "${query}"...`, "info");

            fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`, {
                headers: {'Accept-Language': 'vi,en;q=0.9'}
            })
            .then(res => {
                if (!res.ok) throw new Error("Nominatim Geocoding Failed");
                return res.json();
            })
            .then(results => {
                searchIcon.className = "fa-solid fa-location-arrow";
                
                if (results.length === 0) {
                    showToast("Không tìm thấy địa điểm phù hợp.", "danger");
                    return;
                }

                const result = results[0];
                const lat = parseFloat(result.lat);
                const lng = parseFloat(result.lon);
                const latlng = [lat, lng];

                map.setView(latlng, 16);

                const customIcon = L.divIcon({
                    className: 'custom-marker',
                    html: '<div class="marker-pulse pulse-good"></div><div class="marker-pin marker-good"><i class="fa-solid fa-map-pin"></i></div>',
                    iconSize: [26, 26],
                    iconAnchor: [13, 26]
                });

                if (activeMarker) {
                    activeMarker.setLatLng(latlng);
                } else {
                    activeMarker = L.marker(latlng, { icon: customIcon }).addTo(map);
                }

                selectedAsset = {
                    name: "search_asset_pin",
                    asset_name: "Kết quả tìm kiếm",
                    asset_type: "Khác",
                    status: "Hoạt động tốt",
                    address: result.display_name,
                    latitude: lat,
                    longitude: lng,
                    last_inspected: null
                };

                document.getElementById('detail-name').innerText = selectedAsset.asset_name;
                document.getElementById('detail-type').innerHTML = `<i class="fa-solid fa-magnifying-glass"></i> Điểm tìm thấy`;
                document.getElementById('detail-status').innerHTML = `<span style="color: var(--success); font-weight:600;">Đang định vị</span>`;
                document.getElementById('detail-address').innerText = result.display_name;
                document.getElementById('detail-inspected').innerText = "Chưa thiết lập";
                document.getElementById('detail-coords').innerHTML = `Lat: <strong>${lat.toFixed(5)}</strong>, Lng: <strong>${lng.toFixed(5)}</strong>`;
                
                document.getElementById('detail-household-utilities').style.display = 'none';
                document.getElementById('detail-inspected-row').style.display = 'block';
                document.getElementById('btn-add-asset-modal').style.display = 'none';
                document.getElementById('go-to-report-btn').style.display = 'block';

                document.getElementById('assets-list-card').style.display = 'none';
                document.getElementById('asset-detail-card').style.display = 'flex';
                document.getElementById('report-form-card').style.display = 'none';

                activeMarker.bindPopup(`
                    <div style="color:#0f172a; font-family:'Outfit',sans-serif; font-size:13px; font-weight:600; margin-bottom:4px;">
                        Kết quả tìm kiếm
                    </div>
                    <div style="color:#64748b; font-family:'Outfit',sans-serif; font-size:11px;">
                        ${query}
                    </div>
                `).openPopup();

                showToast("Tìm kiếm và chuyển vùng bản đồ thành công!", "success");
            })
            .catch(err => {
                searchIcon.className = "fa-solid fa-location-arrow";
                showToast("Không tìm thấy kết quả từ hệ thống định vị địa điểm.", "danger");
                console.error(err);
            });
        }

        searchBtn.addEventListener('click', executeSearch);
        searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') executeSearch(); });

        // --- GPS LOCATOR CONTROLLER ---
        document.getElementById('gps-btn').addEventListener('click', () => {
            if (!navigator.geolocation) {
                showToast("Trình duyệt không hỗ trợ định vị GPS.", "danger");
                return;
            }

            showToast("Đang kết nối vệ tinh GPS lấy vị trí của bạn...", "info");
            
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    const lat = pos.coords.latitude;
                    const lng = pos.coords.longitude;
                    const latlng = [lat, lng];

                    map.setView(latlng, 17);

                    const customIcon = L.divIcon({
                        className: 'custom-marker',
                        html: '<div class="marker-pulse pulse-good"></div><div class="marker-pin marker-good"><i class="fa-solid fa-crosshairs"></i></div>',
                        iconSize: [26, 26],
                        iconAnchor: [13, 26]
                    });

                    if (activeMarker) {
                        activeMarker.setLatLng(latlng);
                    } else {
                        activeMarker = L.marker(latlng, { icon: customIcon }).addTo(map);
                    }

                    fetchAddress(lat, lng);
                    showToast("Định vị tọa độ GPS thành công!", "success");
                },
                (err) => {
                    showToast("Không thể truy cập tọa độ định vị GPS của bạn.", "danger");
                },
                { enableHighAccuracy: true, timeout: 5000 }
            );
        });

        // --- MAP THEME CONTROLLER ---
        document.getElementById('theme-btn').addEventListener('click', () => {
            if (currentTheme === 'dark') {
                map.removeLayer(darkTiles);
                lightTiles.addTo(map);
                currentTheme = 'light';
                showToast("Đã đổi sang Bản đồ Sáng (OSM)", "info");
            } else {
                map.removeLayer(lightTiles);
                darkTiles.addTo(map);
                currentTheme = 'dark';
                showToast("Đã đổi sang Bản đồ Tối (Premium Dark)", "info");
            }
        });

        // --- CLEAR PIN ACTION ---
        document.getElementById('clear-btn').addEventListener('click', () => {
            if (activeMarker) {
                map.removeLayer(activeMarker);
                activeMarker = null;
                selectedAsset = null;
                document.getElementById('assets-list-card').style.display = 'flex';
                document.getElementById('asset-detail-card').style.display = 'none';
                document.getElementById('report-form-card').style.display = 'none';
                showToast("Đã xóa điểm ghim tạm thời.", "info");
            } else {
                showToast("Không có điểm ghim tự do nào để xóa.", "danger");
            }
        });

        // --- COPY COORDINATES ACTION ---
        document.getElementById('copy-coords').addEventListener('click', () => {
            if (!selectedAsset) return;
            const text = `${selectedAsset.latitude.toFixed(6)}, ${selectedAsset.longitude.toFixed(6)}`;
            navigator.clipboard.writeText(text)
            .then(() => showToast("Đã sao chép tọa độ vào bộ nhớ tạm!", "success"))
            .catch(() => showToast("Sao chép thất bại.", "danger"));
        });

        // --- INITIAL SYSTEM CHECK ---
        window.addEventListener('load', () => {
            checkSession();
        });

        // --- AREA FILTER LOGIC ---
        let areaHierarchy = {};
        let boundaryLayer = null;
        let popupLayer = null;

        function loadAreaHierarchy() {
            fetch('/api/method/ha_tang_do_thi.api.get_area_hierarchy')
            .then(res => res.json())
            .then(data => {
                areaHierarchy = data.message || {};
                const distSelect = document.getElementById('filter-district');
                if (!distSelect) return;
                distSelect.innerHTML = '<option value="">-- Tất cả Quận/Huyện --</option>';
                Object.keys(areaHierarchy).forEach(d => {
                    distSelect.innerHTML += `<option value="${d}">${d}</option>`;
                });
            });
        }

        const fDistrict = document.getElementById('filter-district');
        if (fDistrict) {
            fDistrict.addEventListener('change', function() {
                const d = this.value;
                const wardSelect = document.getElementById('filter-ward');
                const groupSelect = document.getElementById('filter-group');
                
                wardSelect.innerHTML = '<option value="">-- Tất cả Phường/Xã --</option>';
                groupSelect.innerHTML = '<option value="">-- Tất cả Tổ/Thôn --</option>';
                groupSelect.disabled = true;
                
                if (d && areaHierarchy[d]) {
                    wardSelect.disabled = false;
                    Object.keys(areaHierarchy[d]).forEach(w => {
                        wardSelect.innerHTML += `<option value="${w}">${w}</option>`;
                    });
                    drawBoundary(d, null);
                } else {
                    wardSelect.disabled = true;
                    clearBoundary();
                }
                if(typeof applyFilters === 'function') applyFilters();
            });
        }

        const fWard = document.getElementById('filter-ward');
        if (fWard) {
            fWard.addEventListener('change', function() {
                const d = document.getElementById('filter-district').value;
                const w = this.value;
                const groupSelect = document.getElementById('filter-group');
                
                groupSelect.innerHTML = '<option value="">-- Tất cả Tổ/Thôn --</option>';
                
                if (w && areaHierarchy[d] && areaHierarchy[d][w]) {
                    groupSelect.disabled = false;
                    areaHierarchy[d][w].forEach(g => {
                        groupSelect.innerHTML += `<option value="${g}">${g}</option>`;
                    });
                    drawBoundary(d, w);
                } else {
                    groupSelect.disabled = true;
                    clearBoundary();
                }
                if(typeof applyFilters === 'function') applyFilters();
            });
        }

        const fGroup = document.getElementById('filter-group');
        if (fGroup) {
            fGroup.addEventListener('change', () => { if(typeof applyFilters === 'function') applyFilters(); });
        }

        function applyFilters() {
            const fD = document.getElementById('filter-district');
            const fW = document.getElementById('filter-ward');
            const fG = document.getElementById('filter-group');
            if(!fD || !fW || !fG) return;
            const d = fD.value;
            const w = fW.value;
            const g = fG.value;
            
            if (activeMode === 'urban') {
                if(typeof loadAndRenderAssets === 'function') loadAndRenderAssets(d, w, g);
            } else if (activeMode === 'household') {
                if(typeof loadAllHouseholds === 'function') loadAllHouseholds(d, w, g);
            }
        }

        function clearBoundary() {
            if (boundaryLayer) map.removeLayer(boundaryLayer);
            if (popupLayer) map.removeLayer(popupLayer);
            boundaryLayer = null;
            popupLayer = null;
            window.currentBoundaryGeoJSON = null;
        }

                function drawBoundary(district, ward) {
            clearBoundary();
            if (!district) return;

            let query = '';
            let targetName = '';
            let isWard = false;

            if (ward) {
                query = `${ward}, ${district}, Đà Nẵng`;
                targetName = ward;
                isWard = true;
            } else {
                query = `${district}, Đà Nẵng`;
                targetName = district;
            }
            
            // Lấy thông tin từ backend cho popup (nếu là phường)
            let popupPromise = Promise.resolve(null);
            if (isWard) {
                popupPromise = fetch(`/api/method/ha_tang_do_thi.api.get_ward_details?ward_name=${encodeURIComponent(ward)}`).then(res => res.json()).then(data => data.message);
            }
            
            // Fetch GeoJSON từ Nominatim
            fetch(`https://nominatim.openstreetmap.org/search.php?q=${encodeURIComponent(query)}&polygon_geojson=1&format=json`)
            .then(res => res.json())
            .then(osmData => {
                if (osmData && osmData.length > 0) {
                    const geo = osmData.find(o => o.geojson && (o.geojson.type === 'Polygon' || o.geojson.type === 'MultiPolygon'));
                    if (geo) {
                        const targetGeoJSON = geo.geojson;
                        window.currentBoundaryGeoJSON = targetGeoJSON;
                        
                        let maskCoords = [
                            [ [180, 90], [-180, 90], [-180, -90], [180, -90], [180, 90] ]
                        ];
                        
                        if (targetGeoJSON.type === 'Polygon') {
                            maskCoords.push(targetGeoJSON.coordinates[0]);
                        } else if (targetGeoJSON.type === 'MultiPolygon') {
                            targetGeoJSON.coordinates.forEach(poly => {
                                maskCoords.push(poly[0]);
                            });
                        }
                        
                        const maskGeoJSON = {
                            "type": "Feature",
                            "geometry": {
                                "type": "Polygon",
                                "coordinates": maskCoords
                            }
                        };

                        boundaryLayer = L.geoJSON(maskGeoJSON, {
                            style: {
                                color: '#ef4444',
                                weight: 3,
                                opacity: 1,
                                fillColor: '#000000',
                                fillOpacity: 0.6
                            }
                        }).addTo(map);
                        
                        const targetBounds = L.geoJSON(targetGeoJSON).getBounds();
                        map.fitBounds(targetBounds);
                        
                        popupPromise.then(w => {
                            if (w) {
                                const center = targetBounds.getCenter();
                                popupLayer = L.popup({
                                    className: 'ward-popup', closeButton: false, autoClose: false, closeOnEscapeKey: false, closeOnClick: false
                                })
                                .setLatLng(center)
                                .setContent(`
                                    <div style="text-align:center; padding:8px; font-family:'Outfit';">
                                        <div style="font-size:16px; font-weight:700; color:#ef4444;">${w.ward_name}</div>
                                        <div style="font-size:12px; color:#64748b; margin-bottom:8px;">Thuộc ${w.district}</div>
                                        <div style="display:flex; justify-content:space-between; border-top:1px solid #e2e8f0; padding-top:6px; margin-top:6px; font-size:12px;">
                                            <span style="color:#64748b;">Diện tích:</span><span style="font-weight:600; color:#0f172a;">${w.area || 'N/A'}</span>
                                        </div>
                                        <div style="display:flex; justify-content:space-between; border-top:1px solid #e2e8f0; padding-top:6px; margin-top:6px; font-size:12px;">
                                            <span style="color:#64748b;">Dân số:</span><span style="font-weight:600; color:#0f172a;">${w.population || 'N/A'}</span>
                                        </div>
                                        <div style="display:flex; justify-content:space-between; border-top:1px solid #e2e8f0; padding-top:6px; margin-top:6px; font-size:12px;">
                                            <span style="color:#64748b;">Mật độ:</span><span style="font-weight:600; color:#0f172a;">${w.density || 'N/A'}</span>
                                        </div>
                                    </div>
                                `)
                                .addTo(map);
                            }
                        });

                        // Re-trigger spatial filter on markers
                        if(typeof applyFilters === 'function') applyFilters();
                    }
                }
            });
        }

        document.addEventListener('DOMContentLoaded', () => {
            loadAreaHierarchy();
        });

    