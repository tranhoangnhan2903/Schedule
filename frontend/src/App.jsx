import { useEffect, useMemo, useState } from "react";

const apiUrl = import.meta.env.VITE_API_URL || "";
const authStorageKey = "clinic_auth_user";

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatMonthKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function formatMonthLabel(date) {
  return new Intl.DateTimeFormat("vi-VN", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatDateLabel(dateKey) {
  const date = new Date(dateKey);
  const dayOfWeek = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(date);
  const formatted = new Intl.DateTimeFormat("vi-VN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
  return { dayOfWeek, formatted };
}

function formatDateTime(timestamp) {
  if (!timestamp) return "Không rõ";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Không rõ";
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  }).format(date);
}

function getCalendarDays(activeMonth) {
  const firstDay = new Date(activeMonth.getFullYear(), activeMonth.getMonth(), 1);
  const totalDays = new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7;
  const days = [];

  for (let index = 0; index < 42; index += 1) {
    const dayNumber = index - startOffset + 1;
    const date = new Date(activeMonth.getFullYear(), activeMonth.getMonth(), dayNumber);
    days.push({
      date,
      key: formatDateKey(date),
      isCurrentMonth: dayNumber >= 1 && dayNumber <= totalDays,
      isToday: formatDateKey(date) === formatDateKey(new Date()),
    });
  }

  return days;
}

function getDefaultDaySchedule() {
  return {
    doctors: [],
    ruleNote: "",
    dayDoctorReady: false,
    sessionLimitSang: 40,
    sessionLimitChieu: 50,
    staffRows: [],
  };
}

function cloneDaySchedule(schedule) {
  return {
    doctors: [...(schedule.doctors || [])],
    ruleNote: schedule.ruleNote || "",
    dayDoctorReady: Boolean(schedule.dayDoctorReady),
    sessionLimitSang: Number(schedule.sessionLimitSang || 40),
    sessionLimitChieu: Number(schedule.sessionLimitChieu || 50),
    staffRows: (schedule.staffRows || []).map((row) => ({ ...row })),
  };
}

function getTotals(schedule) {
  return {
    patients: (schedule.staffRows || []).reduce((sum, row) => sum + Number(row.patients || 0), 0),
  };
}

function getSessionTotals(schedule) {
  const totals = { sang: 0, chieu: 0 };
  for (const row of schedule.staffRows || []) {
    const session = row.session === "chieu" ? "chieu" : "sang";
    totals[session] += Number(row.patients || 0);
  }
  return totals;
}

const weekdayOptions = [
  { label: "Thứ 2", value: 1 },
  { label: "Thứ 3", value: 2 },
  { label: "Thứ 4", value: 3 },
  { label: "Thứ 5", value: 4 },
  { label: "Thứ 6", value: 5 },
  { label: "Thứ 7", value: 6 },
  { label: "CN", value: 0 },
];

function AuthPage({ onAuthSuccess }) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loginForm, setLoginForm] = useState({ username: "", password: "" });

  async function handleLogin(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginForm),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Đăng nhập thất bại");
      onAuthSuccess(data.user);
    } catch (authError) {
      setError(authError.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <h1>Đăng nhập hệ thống lịch phòng khám</h1>
        {error ? <p className="auth-error">{error}</p> : null}

        <form className="auth-form" onSubmit={handleLogin}>
          <label>
            <span>Tên đăng nhập</span>
            <input
              type="text"
              value={loginForm.username}
              onChange={(event) => setLoginForm((current) => ({ ...current, username: event.target.value }))}
            />
          </label>
          <label>
            <span>Mật khẩu</span>
            <input
              type="password"
              value={loginForm.password}
              onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))}
            />
          </label>
          <button type="submit" disabled={loading}>
            {loading ? "Đang xử lý..." : "Đăng nhập"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function App() {
  const [authUser, setAuthUser] = useState(() => {
    try {
      const raw = localStorage.getItem(authStorageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [activeMonth, setActiveMonth] = useState(new Date());
  const [selectedDateKey, setSelectedDateKey] = useState(formatDateKey(new Date()));
  const [scheduleByDate, setScheduleByDate] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [entryDraft, setEntryDraft] = useState({ session: "sang", patients: "", note: "" });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "" });
  const [createUserForm, setCreateUserForm] = useState({ name: "", username: "", password: "", role: "" });
  const [ruleForm, setRuleForm] = useState({
    name: "Quy tắc mặc định",
    weekdays: [1, 2, 3, 4, 5],
    limitMorning: 40,
    limitAfternoon: 50,
  });
  const [userList, setUserList] = useState([]);
  const [resetPasswordForm, setResetPasswordForm] = useState({});

  const monthKey = useMemo(() => formatMonthKey(activeMonth), [activeMonth]);
  const calendarDays = useMemo(() => getCalendarDays(activeMonth), [activeMonth]);
  const isAdmin = authUser?.role === "admin";
  const canEditDayDoctorReady = authUser?.role?.split(",").includes("hr") || authUser?.role === "hr";

  async function loadUsers() {
    if (!authUser || authUser.role !== "admin") return;
    try {
      const response = await fetch(`${apiUrl}/api/users?requesterId=${authUser.id}`);
      const data = await response.json();
      if (data.users) setUserList(data.users);
    } catch { /* ignore */ }
  }

  async function loadDefaultRule() {
    try {
      const response = await fetch(`${apiUrl}/api/default-rule`);
      const data = await response.json();
      if (data.name) {
        setRuleForm({
          name: data.name,
          weekdays: data.weekdays || [1, 2, 3, 4, 5],
          limitMorning: data.limitMorning || 40,
          limitAfternoon: data.limitAfternoon || 50,
        });
      }
    } catch { /* ignore */ }
  }

  useEffect(() => {
    if (authUser) {
      loadUsers();
      loadDefaultRule();
    }
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    let cancelled = false;

    async function loadSchedule() {
      try {
        setLoading(true);
        const response = await fetch(`${apiUrl}/api/schedule?month=${monthKey}`);
        if (!response.ok) {
          throw new Error("Không tải được lịch tháng");
        }
        const data = await response.json();
        if (!cancelled) {
          setScheduleByDate(data);
          setLoading(false);
          setError("");
        }
      } catch (loadError) {
        if (!cancelled) {
          setLoading(false);
          setError(loadError.message);
        }
      }
    }

    loadSchedule();

    return () => {
      cancelled = true;
    };
  }, [monthKey, authUser]);

  useEffect(() => {
    const selectedDate = new Date(selectedDateKey);
    if (
      selectedDate.getFullYear() !== activeMonth.getFullYear() ||
      selectedDate.getMonth() !== activeMonth.getMonth()
    ) {
      setSelectedDateKey(formatDateKey(new Date(activeMonth.getFullYear(), activeMonth.getMonth(), 1)));
    }
  }, [activeMonth, selectedDateKey]);

  useEffect(() => {
    setEntryDraft({ session: "sang", patients: "", note: "" });
  }, [selectedDateKey, authUser?.id]);

  const selectedSchedule = useMemo(() => {
    const base = scheduleByDate[selectedDateKey];
    return base ? cloneDaySchedule(base) : getDefaultDaySchedule();
  }, [scheduleByDate, selectedDateKey]);

  const selectedTotals = getTotals(selectedSchedule);
  const sessionTotals = getSessionTotals(selectedSchedule);
  const overloadSessions = [];
  if (sessionTotals.sang > selectedSchedule.sessionLimitSang) overloadSessions.push("buổi sáng");
  if (sessionTotals.chieu > selectedSchedule.sessionLimitChieu) overloadSessions.push("buổi chiều");
  const overloadWarning =
    overloadSessions.length > 0
      ? `Ngày ${formatDateLabel(selectedDateKey).formatted} có thể bị quá tải (${overloadSessions.join(", ")}).`
      : "";

  function handleAuthSuccess(user) {
    setAuthUser(user);
    localStorage.setItem(authStorageKey, JSON.stringify(user));
  }

  function handleLogout() {
    localStorage.removeItem(authStorageKey);
    setAuthUser(null);
  }

  async function handleChangePassword(event) {
    event.preventDefault();
    if (!authUser) return;
    try {
      const response = await fetch(`${apiUrl}/api/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: authUser.id,
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Đổi mật khẩu thất bại");
      setPasswordForm({ currentPassword: "", newPassword: "" });
      setError("");
    } catch (changeError) {
      setError(changeError.message);
    }
  }

  async function handleAdminResetPassword(targetUserId) {
    const newPw = resetPasswordForm[targetUserId];
    if (!newPw || newPw.length < 6) {
      setError("Mật khẩu tối thiểu 6 ký tự");
      return;
    }
    try {
      const response = await fetch(`${apiUrl}/api/auth/admin-reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requesterId: authUser.id,
          targetUserId,
          newPassword: newPw,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Đặt lại mật khẩu thất bại");
      setResetPasswordForm((current) => ({ ...current, [targetUserId]: "" }));
      setError("");
    } catch (resetError) {
      setError(resetError.message);
    }
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    if (!authUser || authUser.role !== "admin") return;
    try {
      const response = await fetch(`${apiUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...createUserForm,
          requesterId: authUser.id,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Tạo người dùng thất bại");
      setCreateUserForm({ name: "", username: "", password: "", role: "" });
      setError("");
      loadUsers();
    } catch (createError) {
      setError(createError.message);
    }
  }

  async function persistDay(dateKey, payload) {
    setSaving(true);
    try {
      const response = await fetch(`${apiUrl}/api/day/${dateKey}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error("Không lưu được dữ liệu ngày");
      }
      setScheduleByDate((current) => ({ ...current, [dateKey]: payload }));
      setError("");
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateSelectedDay(mutator) {
    const next = cloneDaySchedule(selectedSchedule);
    mutator(next);
    await persistDay(selectedDateKey, next);
  }

  async function confirmQuantityEntry() {
    if (!authUser) return;
    const safePatients = Math.max(0, Number(entryDraft.patients || 0));
    const safeNote = (entryDraft.note || "").trim();
    if (safePatients === 0 && safeNote.length === 0) return;

    await updateSelectedDay((draft) => {
      draft.staffRows.push({
        entryKey: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        createdAt: new Date().toISOString(),
        userId: authUser.id,
        userName: authUser.name,
        userRole: authUser.role,
        session: entryDraft.session,
        patients: safePatients,
        note: safeNote,
      });
    });

    setEntryDraft({ session: entryDraft.session, patients: "", note: "" });
  }

  async function applyRuleToMonth() {
    setSaving(true);
    try {
      const applyResponse = await fetch(`${apiUrl}/api/rules/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: monthKey, rule: ruleForm }),
      });
      if (!applyResponse.ok) {
        throw new Error("Không áp được quy tắc");
      }

      const scheduleResponse = await fetch(`${apiUrl}/api/schedule?month=${monthKey}`);
      if (!scheduleResponse.ok) {
        throw new Error("Không tải lại được lịch sau khi áp quy tắc");
      }
      const data = await scheduleResponse.json();
      setScheduleByDate(data);
      setError("");
    } catch (applyError) {
      setError(applyError.message);
    } finally {
      setSaving(false);
    }
  }

  async function applyRuleToDay() {
    setSaving(true);
    try {
      const response = await fetch(`${apiUrl}/api/rules/apply-day`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateKey: selectedDateKey, rule: ruleForm }),
      });
      if (!response.ok) {
        throw new Error("Không áp được quy tắc cho ngày này");
      }

      const scheduleResponse = await fetch(`${apiUrl}/api/schedule?month=${monthKey}`);
      if (scheduleResponse.ok) {
        const data = await scheduleResponse.json();
        setScheduleByDate(data);
      }
      setError("");
    } catch (applyError) {
      setError(applyError.message);
    } finally {
      setSaving(false);
    }
  }

  const monthSummary = calendarDays.map((day) => {
    const schedule = scheduleByDate[day.key] || getDefaultDaySchedule();
    return { ...day, totals: getTotals(schedule), doctorReady: !!schedule.dayDoctorReady };
  });

  if (!authUser) {
    return <AuthPage onAuthSuccess={handleAuthSuccess} />;
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Lịch điều phối phòng khám</p>
          <h1>Quản lý khách khám & nhân viên</h1>
          <p className="hero-user">
            Đăng nhập: <strong>{authUser.name}</strong> ({authUser.role})
          </p>
        </div>
        <div className="hero-metrics">
          <article className="metric-compact">
            <span>Khách khám</span>
            <strong>{selectedTotals.patients}</strong>
          </article>
          <article
            className={`metric-compact ${sessionTotals.sang > selectedSchedule.sessionLimitSang ? "card-warning" : ""}`}
            title={`Buổi sáng: ${sessionTotals.sang}/${selectedSchedule.sessionLimitSang}`}
          >
            <span>Buổi sáng</span>
            <strong>
              {sessionTotals.sang}/{selectedSchedule.sessionLimitSang}
            </strong>
          </article>
          <article
            className={`metric-compact ${sessionTotals.chieu > selectedSchedule.sessionLimitChieu ? "card-warning" : ""}`}
            title={`Buổi chiều: ${sessionTotals.chieu}/${selectedSchedule.sessionLimitChieu}`}
          >
            <span>Buổi chiều</span>
            <strong>
              {sessionTotals.chieu}/{selectedSchedule.sessionLimitChieu}
            </strong>
          </article>
          <article className="header-alert-card">
            <span>Cảnh báo quá tải</span>
            <strong>{overloadWarning ? "Cần chú ý" : "Ổn định"}</strong>
            <p>{overloadWarning || "Không có ngày quá ngưỡng giới hạn cho buổi sáng/chiều."}</p>
          </article>
          <article className="login-card">
            <span>Hệ thống</span>
            <button type="button" onClick={handleLogout}>
              Đăng xuất
            </button>
          </article>
        </div>
      </header>

      <main className={isAdmin ? "layout" : "layout no-rule-panel"}>
        <section className="calendar-panel">
          <div className="panel-head">
            <div>
              <p className="section-label">Lịch tháng</p>
              <h2>{formatMonthLabel(activeMonth)}</h2>
            </div>
            <div className="month-actions">
              <button type="button" onClick={() => setActiveMonth(new Date(activeMonth.getFullYear(), activeMonth.getMonth() - 1, 1))}>
                Tháng trước
              </button>
              <button type="button" onClick={() => setActiveMonth(new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 1))}>
                Tháng sau
              </button>
            </div>
          </div>

          <div className="weekday-row">
            {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="calendar-grid">
            {monthSummary.map((day) => {
              const hasData = day.totals.patients > 0;
              const isDoctorReady = day.doctorReady;
              return (
                <button
                  type="button"
                  key={day.key}
                  className={[
                    "day-card",
                    day.key === selectedDateKey ? "selected" : "",
                    day.isToday ? "today" : "",
                    day.isCurrentMonth ? "" : "outside-month",
                    hasData && day.isCurrentMonth && !isDoctorReady ? "has-data" : "",
                    isDoctorReady && day.isCurrentMonth ? "doctor-ready" : "",
                  ].join(" ")}
                  onClick={() => setSelectedDateKey(day.key)}
                >
                  <span className="day-number">{day.date.getDate()}</span>
                  <div className="day-stats">
                    <div className="metric-line">
                      <span className="metric-label">Khách</span>
                      <span className="metric-value">{day.totals.patients}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="detail-panel">
          <div className="panel-head">
            <div>
              <p className="section-label">Chi tiết ngày</p>
              <h2 className="date-header">{formatDateLabel(selectedDateKey).formatted}</h2>
              <p className="date-header-sub">{formatDateLabel(selectedDateKey).dayOfWeek}</p>
            </div>
            <div className="summary-pills">
              <span>{loading ? "Đang tải..." : `${selectedTotals.patients} khách`}</span>
              <span>{saving ? "Đang lưu..." : "Đã đồng bộ"}</span>
            </div>
          </div>

          {error ? <div className="status-banner error">{error}</div> : null}
          {!error && loading ? <div className="status-banner">Đang đồng bộ dữ liệu lịch...</div> : null}

          <form className="account-box" onSubmit={handleChangePassword}>
            <p className="entry-title">Đổi mật khẩu</p>
            <div className="entry-grid">
              <label>
                <span>Mật khẩu hiện tại</span>
                <input
                  type="password"
                  value={passwordForm.currentPassword}
                  onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.target.value }))}
                />
              </label>
              <label>
                <span>Mật khẩu mới</span>
                <input
                  type="password"
                  value={passwordForm.newPassword}
                  onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))}
                />
              </label>
            </div>
            <div className="confirm-row">
              <button type="submit" className="confirm-button">
                Cập nhật mật khẩu
              </button>
            </div>
          </form>

          <div className="entry-box">
            <p className="entry-title">Nhập dữ liệu theo người đăng nhập</p>
            <div className="entry-grid">
              <label>
                <span>Tên nhân viên</span>
                <input type="text" value={authUser?.name || ""} disabled />
              </label>

              <label>
                <span>Buổi</span>
                <select
                  value={entryDraft.session}
                  onChange={(event) => setEntryDraft((current) => ({ ...current, session: event.target.value }))}
                >
                  <option value="sang">Buổi sáng (7h-11h30)</option>
                  <option value="chieu">Buổi chiều (1h-5h)</option>
                </select>
              </label>

              <label>
                <span>Số lượng khách</span>
                <input
                  type="number"
                  min="0"
                  value={entryDraft.patients}
                  onChange={(event) => setEntryDraft((current) => ({ ...current, patients: event.target.value }))}
                />
              </label>

              <label className="checkbox-field">
                <span>Đủ bác sĩ (theo ngày)</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedSchedule.dayDoctorReady)}
                  disabled={!canEditDayDoctorReady}
                  onChange={(event) =>
                    updateSelectedDay((draft) => {
                      draft.dayDoctorReady = event.target.checked;
                    })
                  }
                />
              </label>

              <label className="entry-note">
                <span>Ghi chú</span>
                <input
                  type="text"
                  value={entryDraft.note}
                  placeholder="Thêm ghi chú"
                  onChange={(event) => setEntryDraft((current) => ({ ...current, note: event.target.value }))}
                />
              </label>
            </div>

            <div className="confirm-row">
              <button type="button" className="confirm-button" onClick={confirmQuantityEntry}>
                Xác nhận số lượng
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tên nhân viên</th>
                  <th>Vai trò</th>
                  <th>Buổi</th>
                  <th>Số lượng khách</th>
                  <th>Thời gian nhập</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {selectedSchedule.staffRows.length === 0 ? (
                  <tr className="empty-row">
                    <td colSpan="6">Chưa có dữ liệu cho ngày này.</td>
                  </tr>
                ) : (
                  selectedSchedule.staffRows.map((row, index) => (
                    <tr key={row.entryKey || `${row.userId}-${index}`}>
                      <td className="name-cell">{row.userName}</td>
                      <td className="role-cell">{row.userRole}</td>
                      <td>{row.session === "chieu" ? "Buổi chiều" : "Buổi sáng"}</td>
                      <td className="patient-count">{row.patients}</td>
                      <td>{formatDateTime(row.createdAt)}</td>
                      <td>{row.note || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="day-status">
            <span>Trạng thái đủ bác sĩ trong ngày:</span>
            <strong>{selectedSchedule.dayDoctorReady ? "Đủ" : "Chưa đủ"}</strong>
          </div>

          {isAdmin ? (
            <label className="note-box">
              <span>Ghi chú quy tắc cho ngày này</span>
              <textarea
                rows="3"
                value={selectedSchedule.ruleNote}
                onChange={(event) =>
                  updateSelectedDay((draft) => {
                    draft.ruleNote = event.target.value;
                  })
                }
              />
            </label>
          ) : null}
        </section>

        {isAdmin ? (
          <aside className="admin-panel">
            <div className="panel-head">
              <div>
                <p className="section-label">Quản lý nhân sự</p>
                <h2>Tạo người dùng</h2>
              </div>
            </div>

            <form className="admin-user-form" onSubmit={handleCreateUser}>
              <label>
                <span>Họ tên</span>
                <input
                  type="text"
                  value={createUserForm.name}
                  onChange={(event) => setCreateUserForm((current) => ({ ...current, name: event.target.value }))}
                />
              </label>
              <label>
                <span>Tên đăng nhập</span>
                <input
                  type="text"
                  value={createUserForm.username}
                  onChange={(event) => setCreateUserForm((current) => ({ ...current, username: event.target.value }))}
                />
              </label>
              <label>
                <span>Mật khẩu</span>
                <input
                  type="password"
                  value={createUserForm.password}
                  onChange={(event) => setCreateUserForm((current) => ({ ...current, password: event.target.value }))}
                />
              </label>
              <label>
                <span>Vai trò</span>
                <select
                  value={createUserForm.role}
                  onChange={(event) => setCreateUserForm((current) => ({ ...current, role: event.target.value }))}
                >
                  <option value="" disabled>— Chọn vai trò —</option>
                  <option value="hr">HR</option>
                  <option value="sale">Sale</option>
                  <option value="telesale">Telesale</option>
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <button type="submit" className="confirm-button">
                Tạo người dùng mới
              </button>
            </form>

            <div className="panel-head" style={{ marginTop: "20px" }}>
              <div>
                <p className="section-label">Danh sách</p>
                <h2>Nhân viên đã tạo</h2>
              </div>
              <button type="button" className="chip" onClick={loadUsers}>Tải lại</button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tên</th>
                    <th>Tài khoản</th>
                    <th>Vai trò</th>
                    <th>Đặt lại mật khẩu</th>
                  </tr>
                </thead>
                <tbody>
                  {userList.filter((u) => u.role !== "admin").length === 0 ? (
                    <tr className="empty-row">
                      <td colSpan="4">Chưa có nhân viên nào.</td>
                    </tr>
                  ) : (
                    userList.filter((u) => u.role !== "admin").map((user) => (
                      <tr key={user.id}>
                        <td className="name-cell">{user.name}</td>
                        <td>{user.username}</td>
                        <td>
                          <span className="badge badge-ok">{user.role}</span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                            <input
                              type="text"
                              placeholder="Mật khẩu mới"
                              value={resetPasswordForm[user.id] || ""}
                              onChange={(event) =>
                                setResetPasswordForm((current) => ({
                                  ...current,
                                  [user.id]: event.target.value,
                                }))
                              }
                              style={{ padding: "6px 8px", fontSize: "12px", width: "120px" }}
                            />
                            <button
                              type="button"
                              className="chip active"
                              style={{ fontSize: "11px", padding: "5px 10px" }}
                              onClick={() => handleAdminResetPassword(user.id)}
                            >
                              Đặt lại
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </aside>
        ) : null}

        {isAdmin ? (
          <aside className="rule-panel">
            <div className="panel-head">
              <div>
                <p className="section-label">Quy tắc mặc định</p>
                <h2>Áp dụng vĩnh viễn</h2>
              </div>
            </div>

            <label>
              <span>Tên quy tắc</span>
              <input
                type="text"
                value={ruleForm.name}
                onChange={(event) => setRuleForm((current) => ({ ...current, name: event.target.value }))}
              />
            </label>

            <label>
              <span>Giới hạn buổi sáng</span>
              <input
                type="number"
                min="1"
                value={ruleForm.limitMorning}
                onChange={(event) => setRuleForm((current) => ({ ...current, limitMorning: Number(event.target.value) }))}
              />
            </label>

            <label>
              <span>Giới hạn buổi chiều</span>
              <input
                type="number"
                min="1"
                value={ruleForm.limitAfternoon}
                onChange={(event) => setRuleForm((current) => ({ ...current, limitAfternoon: Number(event.target.value) }))}
              />
            </label>

            <div>
              <span className="inline-label">Ngày áp dụng (hàng tuần)</span>
              <div className="chip-row">
                {weekdayOptions.map((day) => (
                  <button
                    type="button"
                    key={day.value}
                    className={ruleForm.weekdays.includes(day.value) ? "chip active" : "chip"}
                    onClick={() =>
                      setRuleForm((current) => ({
                        ...current,
                        weekdays: current.weekdays.includes(day.value)
                          ? current.weekdays.filter((value) => value !== day.value)
                          : [...current.weekdays, day.value].sort((left, right) => left - right),
                      }))
                    }
                  >
                    {day.label}
                  </button>
                ))}
              </div>
            </div>

            <button type="button" className="primary-button" onClick={applyRuleToMonth}>
              💾 Lưu & áp quy tắc mặc định
            </button>
            <button
              type="button"
              className="primary-button"
              style={{ marginTop: "8px", background: "linear-gradient(135deg, #f97316, #fb923c)" }}
              onClick={applyRuleToDay}
            >
              📌 Áp riêng cho ngày {formatDateLabel(selectedDateKey).formatted}
            </button>
          </aside>
        ) : null}
      </main>
    </div>
  );
}
