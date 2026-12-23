import React, { useState, useEffect } from 'react';
import { db } from '../config/firebase';
import { collection, getDocs, doc, updateDoc, setDoc } from 'firebase/firestore';

const parseLocalDate = (dateStr) => {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  const match = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed;
};

const calcCurrentAge = (birthDateStr) => {
  const birth = parseLocalDate(birthDateStr);
  if (!birth) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age;
};

// 18歳の誕生日を迎えている（満18歳以上）かどうかを判定
const isAdultByBirthDate = (birthDateStr) => {
  const age = calcCurrentAge(birthDateStr);
  return age !== null && age >= 18;
};

// 表示・編集用に「18歳以上になっていたら自動でチェックを外す」正規化処理
const normalizeUnder18State = (item) => {
  const hasUnder18Flag = Boolean(item.isUnder18);
  const birthDate = item.birthDate || '';
  const adultReached = isAdultByBirthDate(birthDate);

  return {
    isUnder18: adultReached ? false : hasUnder18Flag,
    birthDate,
    guardianName: item.guardianName || '',
    adultReached,
    currentAge: calcCurrentAge(birthDate),
  };
};

// 一般画面(nameKana)と管理画面(kana)のどちらからでもフリガナを取得
const getInstructorKana = (inst) => inst?.nameKana || inst?.kana || '';

const createEmptyNewInstructor = () => ({
  role: 'ZIN',
  activityName: '',
  name: '',
  kana: '',
  email: '',
  memberNo: '',
  password: '',
  isUnder18: false,
  birthDate: '',
  guardianName: '',
  coreSystemChecked: false,
  coreSystemCheckedAt: '',
});

const InstructorsPage = () => {
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    role: 'すべて',
    name: '',
    activityName: '',
    kana: '',
    email: '',
    memberNo: '',
    under18: 'すべて',
    coreSystem: 'すべて',
  });

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newInstructor, setNewInstructor] = useState(createEmptyNewInstructor());
  const [creating, setCreating] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingInstructor, setEditingInstructor] = useState(null);

  const fetchInstructors = async () => {
    try {
      setLoading(true);
      const querySnapshot = await getDocs(collection(db, 'instructors'));
      const instructorList = querySnapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      // LID順に並べる
      instructorList.sort((a, b) =>
        String(a.lid || a.id).localeCompare(String(b.lid || b.id), 'ja', { numeric: true })
      );
      setInstructors(instructorList);
    } catch (error) {
      console.error('代表者データ取得エラー:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInstructors();
  }, []);

  const handleOpenAddModal = () => {
    setNewInstructor(createEmptyNewInstructor());
    setIsAddModalOpen(true);
  };

  const handleNewChange = (e) => {
    const { name, value, type, checked } = e.target;
    setNewInstructor((prev) => {
      const next = {
        ...prev,
        [name]: type === 'checkbox' ? checked : value,
      };
      if (name === 'birthDate' && isAdultByBirthDate(value)) {
        next.isUnder18 = false;
      }
      if (name === 'isUnder18' && !checked) {
        next.guardianName = '';
      }
      return next;
    });
  };

  // L00001 形式の連番LIDを発番
  const generateNextLid = (list) => {
    let maxNum = 0;
    let padLen = 5;

    list.forEach((item) => {
      const candidates = [String(item.lid || '').trim(), String(item.id || '').trim()];
      candidates.forEach((val) => {
        const match = val.match(/^L(\d+)$/i);
        if (match) {
          const num = Number(match[1]);
          if (num > maxNum) {
            maxNum = num;
            padLen = Math.max(5, match[1].length);
          }
        }
      });
    });

    return `L${String(maxNum + 1).padStart(padLen, '0')}`;
  };

  const handleCreateInstructor = async (e) => {
    e.preventDefault();
    if (!newInstructor.name.trim()) {
      return alert('代表者名を入力してください');
    }

    const trimmedPassword = (newInstructor.password || '').trim();
    const hasCustomPassword = trimmedPassword.length > 0;
    const assignedLid = generateNextLid(instructors);
    const todayStr = new Date().toISOString().split('T')[0];
    const trimmedKana = (newInstructor.kana || '').trim();

    const finalIsUnder18 = isAdultByBirthDate(newInstructor.birthDate)
      ? false
      : Boolean(newInstructor.isUnder18);

    try {
      setCreating(true);

      const payload = {
        lid: assignedLid,
        role: newInstructor.role || 'ZIN',
        activityName: (newInstructor.activityName || '').trim(),
        name: newInstructor.name.trim(),
        nameKana: trimmedKana,
        kana: trimmedKana,
        email: (newInstructor.email || '').trim(),
        memberNo: (newInstructor.memberNo || '').trim(),
        isUnder18: finalIsUnder18,
        birthDate: newInstructor.birthDate || '',
        guardianName: finalIsUnder18 ? (newInstructor.guardianName || '').trim() : '',
        coreSystemChecked: Boolean(newInstructor.coreSystemChecked),
        coreSystemCheckedAt: newInstructor.coreSystemChecked ? todayStr : '',
        createdAt: todayStr,
        updatedAt: todayStr,
        ...(hasCustomPassword
          ? {
              password: trimmedPassword,
              isMigrated: false,
              needsPasswordSetup: false,
            }
          : {
              password: '',
              isMigrated: true,
              needsPasswordSetup: true,
            }),
      };

      // ドキュメントIDも LID (例: L00012) と統一して保存
      await setDoc(doc(db, 'instructors', assignedLid), payload);

      setIsAddModalOpen(false);
      setNewInstructor(createEmptyNewInstructor());
      await fetchInstructors();
      alert(
        hasCustomPassword
          ? `代表者（LID: ${assignedLid}）を登録しました！`
          : `代表者（LID: ${assignedLid}）を移行ユーザー扱いで登録しました！`
      );
    } catch (error) {
      console.error('代表者登録エラー:', error);
      alert('登録に失敗しました。');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenEditModal = (inst) => {
    const u18 = normalizeUnder18State(inst);
    setEditingInstructor({
      ...inst,
      role: inst.role || 'ZIN',
      activityName: inst.activityName || '',
      kana: getInstructorKana(inst),
      isUnder18: u18.isUnder18,
      birthDate: u18.birthDate,
      guardianName: u18.guardianName,
      coreSystemChecked: Boolean(inst.coreSystemChecked),
      coreSystemCheckedAt: inst.coreSystemCheckedAt || '',
    });
    setIsModalOpen(true);
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setEditingInstructor((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        [name]: type === 'checkbox' ? checked : value,
      };
      if (name === 'birthDate' && isAdultByBirthDate(value)) {
        next.isUnder18 = false;
      }
      if (name === 'isUnder18' && !checked) {
        next.guardianName = '';
      }
      return next;
    });
  };

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters({
      ...filters,
      [name]: value,
    });
  };

  const handleClearFilters = () => {
    setFilters({
      role: 'すべて',
      name: '',
      activityName: '',
      kana: '',
      email: '',
      memberNo: '',
      under18: 'すべて',
      coreSystem: 'すべて',
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editingInstructor.name) return alert('代表者名を入力してください');

    const todayStr = new Date().toISOString().split('T')[0];
    const trimmedKana = (editingInstructor.kana || '').trim();
    const finalIsUnder18 = isAdultByBirthDate(editingInstructor.birthDate)
      ? false
      : Boolean(editingInstructor.isUnder18);

    const prevChecked = Boolean(
      instructors.find((i) => i.id === editingInstructor.id)?.coreSystemChecked
    );
    const nextChecked = Boolean(editingInstructor.coreSystemChecked);
    const nextCheckedAt = nextChecked
      ? prevChecked && editingInstructor.coreSystemCheckedAt
        ? editingInstructor.coreSystemCheckedAt
        : todayStr
      : '';

    try {
      const docRef = doc(db, 'instructors', editingInstructor.id);
      await updateDoc(docRef, {
        activityName: editingInstructor.activityName || '',
        name: editingInstructor.name,
        nameKana: trimmedKana,
        kana: trimmedKana,
        email: editingInstructor.email || '',
        memberNo: editingInstructor.memberNo || '',
        role: editingInstructor.role || 'ZIN',
        isUnder18: finalIsUnder18,
        birthDate: editingInstructor.birthDate || '',
        guardianName: finalIsUnder18 ? (editingInstructor.guardianName || '').trim() : '',
        coreSystemChecked: nextChecked,
        coreSystemCheckedAt: nextCheckedAt,
        updatedAt: todayStr,
      });

      setIsModalOpen(false);
      fetchInstructors();
      alert('代表者情報を更新しました！');
    } catch (error) {
      console.error('更新エラー:', error);
      alert('更新に失敗しました。');
    }
  };

  const getRoleBadgeStyle = (role) => {
    const currentRole = role || 'ZIN';
    if (currentRole === 'ZES') {
      return { ...styles.badge, backgroundColor: '#dbeafe', color: '#1d4ed8' };
    }
    if (currentRole === 'JAMMER') {
      return { ...styles.badge, backgroundColor: '#fef3c7', color: '#b45309' };
    }
    return { ...styles.badge, backgroundColor: '#f1f5f9', color: '#475569' };
  };

  const filteredInstructors = instructors.filter((inst) => {
    const u18 = normalizeUnder18State(inst);
    const kanaVal = getInstructorKana(inst);

    if (filters.role !== 'すべて') {
      const instRole = inst.role || 'ZIN';
      if (instRole !== filters.role) return false;
    }

    if (filters.under18 === '18歳以下のみ' && !u18.isUnder18) return false;
    if (filters.under18 === '一般のみ' && u18.isUnder18) return false;

    if (filters.coreSystem === '照合済み' && !inst.coreSystemChecked) return false;
    if (filters.coreSystem === '未照合' && inst.coreSystemChecked) return false;

    if (filters.activityName.trim() !== '') {
      const target = (inst.activityName || '').toLowerCase();
      if (!target.includes(filters.activityName.toLowerCase().trim())) return false;
    }

    if (filters.name.trim() !== '') {
      const target = (inst.name || '').toLowerCase();
      if (!target.includes(filters.name.toLowerCase().trim())) return false;
    }

    if (filters.kana.trim() !== '') {
      const target = kanaVal.toLowerCase();
      if (!target.includes(filters.kana.toLowerCase().trim())) return false;
    }

    if (filters.email.trim() !== '') {
      const target = (inst.email || '').toLowerCase();
      if (!target.includes(filters.email.toLowerCase().trim())) return false;
    }

    if (filters.memberNo.trim() !== '') {
      const target = (inst.memberNo || '').toLowerCase();
      if (!target.includes(filters.memberNo.toLowerCase().trim())) return false;
    }

    return true;
  });

  const newInstAge = calcCurrentAge(newInstructor.birthDate);
  const newInstIsAdult = newInstAge !== null && newInstAge >= 18;

  const editInstAge = editingInstructor ? calcCurrentAge(editingInstructor.birthDate) : null;
  const editInstIsAdult = editInstAge !== null && editInstAge >= 18;

  return (
    <div style={styles.container}>
      <div style={styles.headerRow}>
        <h1 style={styles.title}>代表者一覧</h1>
        <button type="button" onClick={handleOpenAddModal} style={styles.addBtn}>
          + 代表者を登録
        </button>
      </div>

      <div style={styles.filterCard}>
        <div style={styles.filterHeader}>
          <span style={{ fontWeight: 'bold', color: '#1e293b' }}>🔍 検索フィルター（AND条件）</span>
          <button onClick={handleClearFilters} style={styles.clearBtn}>条件クリア</button>
        </div>
        <div style={styles.filterGrid}>
          <label style={styles.filterLabel}>
            区分:
            <select
              name="role"
              value={filters.role}
              onChange={handleFilterChange}
              style={styles.input}
            >
              <option value="すべて">すべて</option>
              <option value="ZIN">ZIN</option>
              <option value="ZES">ZES</option>
              <option value="JAMMER">JAMMER</option>
            </select>
          </label>

          <label style={styles.filterLabel}>
            基幹照合:
            <select
              name="coreSystem"
              value={filters.coreSystem}
              onChange={handleFilterChange}
              style={styles.input}
            >
              <option value="すべて">すべて</option>
              <option value="照合済み">照合済み</option>
              <option value="未照合">未照合</option>
            </select>
          </label>

          <label style={styles.filterLabel}>
            18歳以下:
            <select
              name="under18"
              value={filters.under18}
              onChange={handleFilterChange}
              style={styles.input}
            >
              <option value="すべて">すべて</option>
              <option value="18歳以下のみ">18歳以下のみ</option>
              <option value="一般のみ">一般のみ</option>
            </select>
          </label>

          <label style={styles.filterLabel}>
            活動名:
            <input
              type="text"
              name="activityName"
              value={filters.activityName}
              onChange={handleFilterChange}
              placeholder="例: スタジオネーム"
              style={styles.input}
            />
          </label>

          <label style={styles.filterLabel}>
            代表者名:
            <input
              type="text"
              name="name"
              value={filters.name}
              onChange={handleFilterChange}
              placeholder="例: 山田"
              style={styles.input}
            />
          </label>

          <label style={styles.filterLabel}>
            ふりがな:
            <input
              type="text"
              name="kana"
              value={filters.kana}
              onChange={handleFilterChange}
              placeholder="例: やまだ"
              style={styles.input}
            />
          </label>

          <label style={styles.filterLabel}>
            Email:
            <input
              type="text"
              name="email"
              value={filters.email}
              onChange={handleFilterChange}
              placeholder="例: @example.com"
              style={styles.input}
            />
          </label>

          <label style={styles.filterLabel}>
            ZIN No:
            <input
              type="text"
              name="memberNo"
              value={filters.memberNo}
              onChange={handleFilterChange}
              placeholder="例: 1234"
              style={styles.input}
            />
          </label>
        </div>
      </div>

      <div style={styles.card}>
        <div style={styles.countInfo}>
          <strong>一致件数:</strong> {filteredInstructors.length} 名
          <span style={{ fontSize: '0.9rem', color: '#64748b', marginLeft: '8px' }}>
            （登録総数: {instructors.length} 名）
          </span>
          <span style={{ fontSize: '0.85rem', color: '#64748b', marginLeft: '10px' }}>
            （行をクリックすると編集・照合確認ができます）
          </span>
        </div>

        <div style={styles.tableWrapper}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>LID</th>
                <th style={styles.th}>区分</th>
                <th style={styles.th}>活動名</th>
                <th style={styles.th}>代表者名</th>
                <th style={styles.th}>ふりがな</th>
                <th style={styles.th}>18歳以下</th>
                <th style={styles.th}>Emailアドレス</th>
                <th style={styles.th}>ZIN No</th>
                <th style={styles.th}>登録日</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="9" style={styles.emptyTd}>読み込み中...</td>
                </tr>
              ) : filteredInstructors.length === 0 ? (
                <tr>
                  <td colSpan="9" style={styles.emptyTd}>
                    条件に一致する代表者情報はありません。
                  </td>
                </tr>
              ) : (
                filteredInstructors.map((inst) => {
                  const u18 = normalizeUnder18State(inst);
                  const displayKana = getInstructorKana(inst);
                  return (
                    <tr
                      key={inst.id}
                      onClick={() => handleOpenEditModal(inst)}
                      style={styles.clickableRow}
                    >
                      <td style={{ ...styles.td, fontWeight: 'bold', color: '#2563eb' }}>
                        {inst.lid || inst.id}
                      </td>
                      <td style={styles.td}>
                        <span style={getRoleBadgeStyle(inst.role)}>
                          {inst.role || 'ZIN'}
                        </span>
                      </td>
                      <td style={{ ...styles.td, color: '#475569' }}>{inst.activityName || '-'}</td>
                      <td style={{ ...styles.td, fontWeight: 'bold' }}>{inst.name}</td>
                      <td style={styles.td}>{displayKana || '-'}</td>
                      <td style={styles.td}>
                        {u18.isUnder18 ? (
                          <div>
                            <span style={styles.under18Badge}>18歳以下</span>
                            {u18.birthDate && (
                              <div style={styles.subMetaText}>
                                {u18.birthDate}（{u18.currentAge !== null ? `${u18.currentAge}歳` : ''}）
                              </div>
                            )}
                          </div>
                        ) : u18.adultReached && inst.isUnder18 ? (
                          <span style={styles.autoReleasedBadge}>
                            18歳到達（自動解除）
                          </span>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>-</span>
                        )}
                      </td>
                      <td style={styles.td}>{inst.email || '-'}</td>
                      <td style={styles.td}>{inst.memberNo || '-'}</td>
                      <td style={styles.td}>{inst.createdAt || '-'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* --- 新規登録モーダル --- */}
      {isAddModalOpen && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <h2 style={{ marginTop: 0, marginBottom: '15px', fontSize: '1.25rem', color: '#0f172a' }}>
              代表者の新規登録
            </h2>
            <form onSubmit={handleCreateInstructor} style={styles.form}>
              <label style={styles.label}>
                区分:
                <select
                  name="role"
                  value={newInstructor.role}
                  onChange={handleNewChange}
                  style={styles.input}
                >
                  <option value="ZIN">ZIN</option>
                  <option value="ZES">ZES</option>
                  <option value="JAMMER">JAMMER</option>
                </select>
              </label>

              <label style={styles.label}>
                活動名:
                <input
                  type="text"
                  name="activityName"
                  value={newInstructor.activityName}
                  onChange={handleNewChange}
                  placeholder="例: スタジオネームなど"
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                代表者名 <span style={{ color: '#dc2626' }}>*</span>:
                <input
                  type="text"
                  name="name"
                  value={newInstructor.name}
                  onChange={handleNewChange}
                  required
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                代表者フリガナ:
                <input
                  type="text"
                  name="kana"
                  value={newInstructor.kana}
                  onChange={handleNewChange}
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                Emailアドレス:
                <input
                  type="email"
                  name="email"
                  value={newInstructor.email}
                  onChange={handleNewChange}
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                ZIN No:
                <input
                  type="text"
                  name="memberNo"
                  value={newInstructor.memberNo}
                  onChange={handleNewChange}
                  style={styles.input}
                />
              </label>

              {/* 18歳以下設定ブロック */}
              <div style={styles.sectionBox}>
                <label style={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    name="isUnder18"
                    checked={newInstIsAdult ? false : Boolean(newInstructor.isUnder18)}
                    disabled={newInstIsAdult}
                    onChange={handleNewChange}
                    style={styles.checkboxInput}
                  />
                  <span>18歳以下</span>
                </label>

                <label style={{ ...styles.label, marginTop: '8px' }}>
                  生年月日:
                  <input
                    type="date"
                    name="birthDate"
                    value={newInstructor.birthDate}
                    onChange={handleNewChange}
                    style={styles.input}
                  />
                  {newInstAge !== null && (
                    <span
                      style={{
                        fontSize: '0.78rem',
                        color: newInstIsAdult ? '#64748b' : '#b45309',
                        fontWeight: 'bold',
                      }}
                    >
                      現在: 満{newInstAge}歳
                      {newInstIsAdult ? '（18歳の誕生日を迎えているためチェックは自動で外れます）' : ''}
                    </span>
                  )}
                </label>

                {!newInstIsAdult && newInstructor.isUnder18 && (
                  <label style={{ ...styles.label, marginTop: '8px' }}>
                    保護者名:
                    <input
                      type="text"
                      name="guardianName"
                      value={newInstructor.guardianName}
                      onChange={handleNewChange}
                      placeholder="保護者のお名前"
                      style={styles.input}
                    />
                  </label>
                )}
              </div>

              {/* 基幹システム照合確認ブロック */}
              <div style={styles.coreCheckBox}>
                <label style={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    name="coreSystemChecked"
                    checked={Boolean(newInstructor.coreSystemChecked)}
                    onChange={handleNewChange}
                    style={styles.checkboxInput}
                  />
                  <span>管理者が基幹システムと照合して確認済み</span>
                </label>
              </div>

              <label style={styles.label}>
                パスワード（任意）:
                <input
                  type="password"
                  name="password"
                  value={newInstructor.password}
                  onChange={handleNewChange}
                  placeholder="未入力の場合は移行ユーザーと同じ扱いになります"
                  style={styles.input}
                />
                <span style={styles.helperText}>
                  ※ 入力した場合はそのパスワードを設定し、未入力の場合は移行ユーザーと同じ扱いになります。
                </span>
              </label>

              <div style={styles.modalActions}>
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  disabled={creating}
                  style={styles.cancelBtn}
                >
                  キャンセル
                </button>
                <button type="submit" disabled={creating} style={styles.addBtn}>
                  {creating ? '登録中...' : '登録する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- 編集モーダル --- */}
      {isModalOpen && editingInstructor && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <h2 style={{ marginTop: 0, marginBottom: '15px', fontSize: '1.25rem', color: '#0f172a' }}>
              代表者情報の編集 ({editingInstructor.lid || editingInstructor.id})
            </h2>
            <form onSubmit={handleSave} style={styles.form}>
              <label style={styles.label}>
                LID (変更不可):
                <input
                  type="text"
                  value={editingInstructor.lid || editingInstructor.id}
                  disabled
                  style={{ ...styles.input, backgroundColor: '#f1f5f9', color: '#64748b' }}
                />
              </label>

              <label style={styles.label}>
                区分:
                <select
                  name="role"
                  value={editingInstructor.role || 'ZIN'}
                  onChange={handleChange}
                  style={styles.input}
                >
                  <option value="ZIN">ZIN</option>
                  <option value="ZES">ZES</option>
                  <option value="JAMMER">JAMMER</option>
                </select>
              </label>

              <label style={styles.label}>
                活動名:
                <input
                  type="text"
                  name="activityName"
                  value={editingInstructor.activityName || ''}
                  onChange={handleChange}
                  placeholder="例: サークル名やアーティスト名など"
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                代表者名:
                <input
                  type="text"
                  name="name"
                  value={editingInstructor.name}
                  onChange={handleChange}
                  required
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                代表者フリガナ:
                <input
                  type="text"
                  name="kana"
                  value={editingInstructor.kana}
                  onChange={handleChange}
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                Emailアドレス:
                <input
                  type="email"
                  name="email"
                  value={editingInstructor.email}
                  onChange={handleChange}
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                ZIN No:
                <input
                  type="text"
                  name="memberNo"
                  value={editingInstructor.memberNo}
                  onChange={handleChange}
                  style={styles.input}
                />
              </label>

              {/* 18歳以下設定ブロック */}
              <div style={styles.sectionBox}>
                <label style={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    name="isUnder18"
                    checked={editInstIsAdult ? false : Boolean(editingInstructor.isUnder18)}
                    disabled={editInstIsAdult}
                    onChange={handleChange}
                    style={styles.checkboxInput}
                  />
                  <span>18歳以下</span>
                </label>

                <label style={{ ...styles.label, marginTop: '8px' }}>
                  生年月日:
                  <input
                    type="date"
                    name="birthDate"
                    value={editingInstructor.birthDate || ''}
                    onChange={handleChange}
                    style={styles.input}
                  />
                  {editInstAge !== null && (
                    <span
                      style={{
                        fontSize: '0.78rem',
                        color: editInstIsAdult ? '#64748b' : '#b45309',
                        fontWeight: 'bold',
                      }}
                    >
                      現在: 満{editInstAge}歳
                      {editInstIsAdult ? '（18歳の誕生日を迎えているためチェックは自動で外れます）' : ''}
                    </span>
                  )}
                </label>

                {!editInstIsAdult && editingInstructor.isUnder18 && (
                  <label style={{ ...styles.label, marginTop: '8px' }}>
                    保護者名:
                    <input
                      type="text"
                      name="guardianName"
                      value={editingInstructor.guardianName || ''}
                      onChange={handleChange}
                      placeholder="保護者のお名前"
                      style={styles.input}
                    />
                  </label>
                )}
              </div>

              {/* 基幹システム照合確認ブロック */}
              <div style={styles.coreCheckBox}>
                <label style={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    name="coreSystemChecked"
                    checked={Boolean(editingInstructor.coreSystemChecked)}
                    onChange={handleChange}
                    style={styles.checkboxInput}
                  />
                  <span>管理者が基幹システムと照合して確認済み</span>
                </label>
                {editingInstructor.coreSystemChecked && editingInstructor.coreSystemCheckedAt && (
                  <div style={{ fontSize: '0.78rem', color: '#15803d', marginTop: '4px' }}>
                    照合確認日: {editingInstructor.coreSystemCheckedAt}
                  </div>
                )}
              </div>

              <div style={styles.modalActions}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={styles.cancelBtn}
                >
                  キャンセル
                </button>
                <button type="submit" style={styles.submitBtn}>
                  変更を保存
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const styles = {
  container: {
    width: '100%',
    maxWidth: '100%',
    boxSizing: 'border-box',
    padding: '20px',
    backgroundColor: '#f8fafc',
    minHeight: '100vh',
    fontFamily: 'sans-serif',
    overflowX: 'hidden',
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    marginBottom: '16px',
  },
  title: {
    fontSize: '1.5rem',
    fontWeight: 'bold',
    color: '#0f172a',
    margin: 0,
  },
  addBtn: {
    padding: '9px 18px',
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#ea580c',
    color: '#ffffff',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '0.9rem',
    whiteSpace: 'nowrap',
  },
  filterCard: {
    background: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    padding: '16px 20px',
    marginBottom: '16px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
    boxSizing: 'border-box',
    width: '100%',
  },
  filterHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '12px',
    flexWrap: 'wrap',
    gap: '8px',
  },
  clearBtn: {
    padding: '4px 10px',
    borderRadius: '4px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#f8fafc',
    color: '#64748b',
    fontSize: '0.8rem',
    cursor: 'pointer',
  },
  filterGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '10px',
    width: '100%',
  },
  filterLabel: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    fontSize: '0.8rem',
    color: '#475569',
    fontWeight: 'bold',
    minWidth: 0,
  },
  card: {
    background: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    padding: '20px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
    boxSizing: 'border-box',
    width: '100%',
  },
  countInfo: {
    fontSize: '1rem',
    color: '#1e293b',
    marginBottom: '14px',
    flexWrap: 'wrap',
    display: 'flex',
    alignItems: 'center',
  },
  tableWrapper: {
    width: '100%',
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
    fontSize: '0.85rem',
  },
  th: {
    backgroundColor: '#f6b179',
    color: '#1e293b',
    padding: '10px 12px',
    fontWeight: 'bold',
    whiteSpace: 'nowrap',
  },
  clickableRow: {
    cursor: 'pointer',
    transition: 'background-color 0.15s ease',
  },
  td: {
    padding: '12px',
    color: '#334155',
    whiteSpace: 'nowrap',
    borderBottom: '1px solid #f1f5f9',
  },
  badge: {
    display: 'inline-block',
    padding: '3px 9px',
    borderRadius: '9999px',
    fontSize: '0.76rem',
    fontWeight: 'bold',
  },
  under18Badge: {
    display: 'inline-block',
    backgroundColor: '#fef3c7',
    color: '#b45309',
    border: '1px solid #fcd34d',
    padding: '2px 8px',
    borderRadius: '9999px',
    fontSize: '0.72rem',
    fontWeight: 'bold',
  },
  autoReleasedBadge: {
    display: 'inline-block',
    backgroundColor: '#f1f5f9',
    color: '#64748b',
    border: '1px solid #cbd5e1',
    padding: '2px 8px',
    borderRadius: '9999px',
    fontSize: '0.72rem',
    fontWeight: 'bold',
  },
  checkboxLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '0.88rem',
    fontWeight: 'bold',
    color: '#1e293b',
    cursor: 'pointer',
  },
  checkboxInput: {
    width: '16px',
    height: '16px',
    cursor: 'pointer',
  },
  subMetaText: {
    fontSize: '0.72rem',
    color: '#64748b',
    marginTop: '2px',
  },
  sectionBox: {
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '12px',
  },
  coreCheckBox: {
    backgroundColor: '#f0fdf4',
    border: '1px solid #86efac',
    borderRadius: '8px',
    padding: '12px',
  },
  emptyTd: {
    padding: '40px',
    textAlign: 'center',
    color: '#94a3b8',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
    padding: '16px',
    boxSizing: 'border-box',
  },
  modalContent: {
    background: '#ffffff',
    padding: '30px',
    borderRadius: '12px',
    width: '480px',
    maxWidth: '95%',
    maxHeight: '90vh',
    overflowY: 'auto',
    boxSizing: 'border-box',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  label: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    fontSize: '0.88rem',
    color: '#334155',
    fontWeight: 'bold',
  },
  input: {
    width: '100%',
    boxSizing: 'border-box',
    padding: '7px 10px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontWeight: 'normal',
    fontSize: '0.88rem',
    backgroundColor: '#ffffff',
  },
  helperText: {
    fontSize: '0.78rem',
    color: '#64748b',
    fontWeight: 'normal',
  },
  modalActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '10px',
    marginTop: '15px',
  },
  cancelBtn: {
    padding: '8px 16px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    background: '#fff',
    cursor: 'pointer',
  },
  submitBtn: {
    padding: '8px 16px',
    borderRadius: '6px',
    border: 'none',
    background: '#2563eb',
    color: '#fff',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
};

export default InstructorsPage;