import React, { useState, useEffect } from 'react';
import { db } from '../config/firebase';
import { collection, getDocs, doc, updateDoc, addDoc } from 'firebase/firestore';

const createEmptyNewInstructor = () => ({
  role: 'ZIN',
  activityName: '',
  name: '',
  kana: '',
  email: '',
  memberNo: '',
  password: '',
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
    const { name, value } = e.target;
    setNewInstructor((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const generateNextLid = (list) => {
    const numericLids = list
      .map((item) => String(item.lid || '').trim())
      .filter((val) => /^\d+$/.test(val))
      .map((val) => Number(val));

    if (numericLids.length > 0) {
      const maxNum = Math.max(...numericLids);
      const sampleStr = list
        .map((item) => String(item.lid || '').trim())
        .find((val) => Number(val) === maxNum);
      const nextNumStr = String(maxNum + 1);
      if (sampleStr && sampleStr.length > nextNumStr.length && sampleStr.startsWith('0')) {
        return nextNumStr.padStart(sampleStr.length, '0');
      }
      return nextNumStr;
    }

    return `LID_${Date.now()}`;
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

    try {
      setCreating(true);

      const payload = {
        lid: assignedLid,
        role: newInstructor.role || 'ZIN',
        activityName: (newInstructor.activityName || '').trim(),
        name: newInstructor.name.trim(),
        kana: (newInstructor.kana || '').trim(),
        email: (newInstructor.email || '').trim(),
        memberNo: (newInstructor.memberNo || '').trim(),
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

      await addDoc(collection(db, 'instructors'), payload);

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
    setEditingInstructor({
      ...inst,
      role: inst.role || 'ZIN',
      activityName: inst.activityName || '',
    });
    setIsModalOpen(true);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setEditingInstructor({
      ...editingInstructor,
      [name]: value,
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
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editingInstructor.name) return alert('代表者名を入力してください');

    try {
      const docRef = doc(db, 'instructors', editingInstructor.id);
      await updateDoc(docRef, {
        activityName: editingInstructor.activityName || '',
        name: editingInstructor.name,
        kana: editingInstructor.kana || '',
        email: editingInstructor.email || '',
        memberNo: editingInstructor.memberNo || '',
        role: editingInstructor.role || 'ZIN',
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
    if (filters.role !== 'すべて') {
      const instRole = inst.role || 'ZIN';
      if (instRole !== filters.role) return false;
    }

    if (filters.activityName.trim() !== '') {
      const target = (inst.activityName || '').toLowerCase();
      if (!target.includes(filters.activityName.toLowerCase().trim())) return false;
    }

    if (filters.name.trim() !== '') {
      const target = (inst.name || '').toLowerCase();
      if (!target.includes(filters.name.toLowerCase().trim())) return false;
    }

    if (filters.kana.trim() !== '') {
      const target = (inst.kana || '').toLowerCase();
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
            活動名:
            <input
              type="text"
              name="activityName"
              value={filters.activityName}
              onChange={handleFilterChange}
              placeholder="例: スタジオネームなど"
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
            （行をクリックすると編集できます）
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
                <th style={styles.th}>Emailアドレス</th>
                <th style={styles.th}>ZIN No</th>
                <th style={styles.th}>登録日</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" style={styles.emptyTd}>読み込み中...</td>
                </tr>
              ) : filteredInstructors.length === 0 ? (
                <tr>
                  <td colSpan="8" style={styles.emptyTd}>
                    条件に一致する代表者情報はありません。
                  </td>
                </tr>
              ) : (
                filteredInstructors.map((inst) => (
                  <tr
                    key={inst.id}
                    onClick={() => handleOpenEditModal(inst)}
                    style={styles.clickableRow}
                  >
                    <td style={{ ...styles.td, fontWeight: 'bold', color: '#2563eb' }}>{inst.lid}</td>
                    <td style={styles.td}>
                      <span style={getRoleBadgeStyle(inst.role)}>
                        {inst.role || 'ZIN'}
                      </span>
                    </td>
                    <td style={{ ...styles.td, color: '#475569' }}>{inst.activityName || '-'}</td>
                    <td style={{ ...styles.td, fontWeight: 'bold' }}>{inst.name}</td>
                    <td style={styles.td}>{inst.kana || '-'}</td>
                    <td style={styles.td}>{inst.email || '-'}</td>
                    <td style={styles.td}>{inst.memberNo || '-'}</td>
                    <td style={styles.td}>{inst.createdAt || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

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

      {isModalOpen && editingInstructor && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <h2 style={{ marginTop: 0, marginBottom: '15px', fontSize: '1.25rem', color: '#0f172a' }}>
              代表者情報の編集 ({editingInstructor.lid})
            </h2>
            <form onSubmit={handleSave} style={styles.form}>
              <label style={styles.label}>
                LID (変更不可):
                <input
                  type="text"
                  value={editingInstructor.lid}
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
    padding: '20px 30px',
    backgroundColor: '#f8fafc',
    minHeight: '100vh',
    fontFamily: 'sans-serif',
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    marginBottom: '20px',
  },
  title: {
    fontSize: '1.6rem',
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
  },
  filterCard: {
    background: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    padding: '20px',
    marginBottom: '20px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
  },
  filterHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '15px',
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
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: '12px',
  },
  filterLabel: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    fontSize: '0.82rem',
    color: '#475569',
    fontWeight: 'bold',
  },
  card: {
    background: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    padding: '24px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
  },
  countInfo: {
    fontSize: '1.05rem',
    color: '#1e293b',
    marginBottom: '16px',
  },
  tableWrapper: {
    width: '100%',
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
    fontSize: '0.88rem',
  },
  th: {
    backgroundColor: '#f6b179',
    color: '#1e293b',
    padding: '12px 14px',
    fontWeight: 'bold',
    whiteSpace: 'nowrap',
  },
  clickableRow: {
    cursor: 'pointer',
    transition: 'background-color 0.15s ease',
  },
  td: {
    padding: '14px',
    color: '#334155',
    whiteSpace: 'nowrap',
  },
  badge: {
    display: 'inline-block',
    padding: '4px 10px',
    borderRadius: '9999px',
    fontSize: '0.78rem',
    fontWeight: 'bold',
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
    padding: '8px 12px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontWeight: 'normal',
    fontSize: '0.9rem',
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