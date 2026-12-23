import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../config/firebase';
import { collection, addDoc, getDocs, serverTimestamp } from 'firebase/firestore';

const PREFECTURES = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県',
  '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
  '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
  '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', 'その他'
];

const INITIAL_FORM = {
  name: '',
  prefecture: '東京都',
  location: '',
  isPublic: true,
  eventDate: '',
  startTime: '',
  endTime: '',
  registerStart: '',
  registerEnd: '',
  minMembers: 1,
  maxMembers: 9,
  instructorIds: []
};

const EventsPage = () => {
  const navigate = useNavigate();

  const [events, setEvents] = useState([]);
  const [teamsByEvent, setTeamsByEvent] = useState({});
  const [eligibleInstructors, setEligibleInstructors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // 絞り込みフィルター用の状態
  const [filterYear, setFilterYear] = useState('all');
  const [filterPrefecture, setFilterPrefecture] = useState('all');
  const [leaderKeyword, setLeaderKeyword] = useState('');
  const [memberKeyword, setMemberKeyword] = useState('');

  const [formData, setFormData] = useState(INITIAL_FORM);

  const fetchEventsAndInstructors = async () => {
    try {
      setLoading(true);

      // ZES / JAMMER の代表者を取得
      const instSnap = await getDocs(collection(db, 'instructors'));
      const filteredInst = instSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((inst) => ['ZES', 'JAMMER'].includes(inst.role));
      setEligibleInstructors(filteredInst);

      const querySnapshot = await getDocs(collection(db, 'events'));
      const eventList = querySnapshot.docs.map((d) => ({
        id: d.id,
        ...d.data()
      }));
      setEvents(eventList);

      const teamMap = {};
      await Promise.all(
        eventList.map(async (ev) => {
          try {
            const tSnap = await getDocs(collection(db, 'events', ev.id, 'teams'));
            teamMap[ev.id] = tSnap.docs.map((tDoc) => ({
              id: tDoc.id,
              ...tDoc.data()
            }));
          } catch (tErr) {
            console.error(`イベント(${ev.id})のチーム取得エラー:`, tErr);
            teamMap[ev.id] = [];
          }
        })
      );
      setTeamsByEvent(teamMap);
    } catch (error) {
      console.error('データ取得エラー:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEventsAndInstructors();
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleToggleInstructor = (instructorId) => {
    setFormData((prev) => {
      const exists = prev.instructorIds.includes(instructorId);
      return {
        ...prev,
        instructorIds: exists
          ? prev.instructorIds.filter((id) => id !== instructorId)
          : [...prev.instructorIds, instructorId]
      };
    });
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (!formData.name) return alert('カリエンテ名を入力してください');

    try {
      const selectedInstructors = eligibleInstructors
        .filter((inst) => formData.instructorIds.includes(inst.id))
        .map((inst) => ({
          id: inst.id,
          lid: inst.lid || '',
          name: inst.name || '',
          role: inst.role || '',
          email: inst.email || ''
        }));

      await addDoc(collection(db, 'events'), {
        ...formData,
        assignedInstructors: selectedInstructors,
        teamCount: 0,
        createdAt: serverTimestamp()
      });

      setIsModalOpen(false);
      setFormData(INITIAL_FORM);

      fetchEventsAndInstructors();
      alert('Firestoreに保存されました！');
    } catch (error) {
      console.error('保存エラー:', error);
      alert('保存に失敗しました。');
    }
  };

  const handleRowClick = (eventId) => {
    navigate(`/events/${eventId}`);
  };

  const handleResetFilters = () => {
    setFilterYear('all');
    setFilterPrefecture('all');
    setLeaderKeyword('');
    setMemberKeyword('');
  };

  const formatInstructorsLabel = (event) => {
    const list = Array.isArray(event.assignedInstructors) ? event.assignedInstructors : [];
    if (list.length === 0) return '-';
    return list.map((inst) => `${inst.name}${inst.role ? ` (${inst.role})` : ''}`).join('、 ');
  };

  const todayStr = new Date().toISOString().split('T')[0];
  const normalizedLeaderKw = leaderKeyword.trim().toLowerCase();
  const normalizedMemberKw = memberKeyword.trim().toLowerCase();

  const filteredEvents = events.filter((event) => {
    const eventYear = event.eventDate ? event.eventDate.split('-')[0] : '';
    const matchYear = filterYear === 'all' || eventYear === filterYear;
    const matchPref = filterPrefecture === 'all' || event.prefecture === filterPrefecture;
    if (!matchYear || !matchPref) return false;

    const eventTeams = teamsByEvent[event.id] || [];

    const matchLeader =
      !normalizedLeaderKw ||
      eventTeams.some((team) => {
        const leaderName = (team.leaderName || '').toLowerCase();
        const leaderLid = (team.leaderLid || '').toLowerCase();
        const tName = (team.teamName || team.name || '').toLowerCase();
        return (
          leaderName.includes(normalizedLeaderKw) ||
          leaderLid.includes(normalizedLeaderKw) ||
          tName.includes(normalizedLeaderKw)
        );
      });

    const matchMember =
      !normalizedMemberKw ||
      eventTeams.some((team) =>
        (team.members || []).some((m) => {
          const mName = (m.name || '').toLowerCase();
          const mKana = (m.kana || '').toLowerCase();
          const mNo = (m.memberNo || '').toLowerCase();
          return (
            mName.includes(normalizedMemberKw) ||
            mKana.includes(normalizedMemberKw) ||
            mNo.includes(normalizedMemberKw)
          );
        })
      );

    return matchLeader && matchMember;
  });

  const getMatchedSummary = (eventId) => {
    if (!normalizedLeaderKw && !normalizedMemberKw) return null;
    const eventTeams = teamsByEvent[eventId] || [];

    const matchedInfo = [];
    eventTeams.forEach((team) => {
      const leaderName = team.leaderName || '';
      const leaderLid = team.leaderLid || '';
      const tName = team.teamName || team.name || '無題チーム';
      const kidsTag = team.isKidsTeam ? '[キッズ] ' : '';

      const leaderHit =
        !normalizedLeaderKw ||
        leaderName.toLowerCase().includes(normalizedLeaderKw) ||
        leaderLid.toLowerCase().includes(normalizedLeaderKw) ||
        tName.toLowerCase().includes(normalizedLeaderKw);

      const hitMembers = (team.members || []).filter((m) => {
        if (!normalizedMemberKw) return false;
        return (
          (m.name || '').toLowerCase().includes(normalizedMemberKw) ||
          (m.kana || '').toLowerCase().includes(normalizedMemberKw) ||
          (m.memberNo || '').toLowerCase().includes(normalizedMemberKw)
        );
      });

      const memberHit = !normalizedMemberKw || hitMembers.length > 0;

      if (leaderHit && memberHit) {
        if (normalizedMemberKw && hitMembers.length > 0) {
          matchedInfo.push(
            `${kidsTag}${tName}（代表: ${leaderName || '-'} / メンバー: ${hitMembers.map((m) => m.name).join('、')}）`
          );
        } else {
          matchedInfo.push(`${kidsTag}${tName}（代表: ${leaderName || '-'}）`);
        }
      }
    });

    return matchedInfo;
  };

  const upcomingEvents = filteredEvents.filter((event) => !event.eventDate || event.eventDate >= todayStr);
  const pastEvents = filteredEvents.filter((event) => event.eventDate && event.eventDate < todayStr);

  const availableYears = Array.from(
    new Set(events.map((e) => (e.eventDate ? e.eventDate.split('-')[0] : '')).filter(Boolean))
  )
    .sort()
    .reverse();

  const hasActiveFilter =
    filterYear !== 'all' ||
    filterPrefecture !== 'all' ||
    Boolean(normalizedLeaderKw) ||
    Boolean(normalizedMemberKw);

  const renderTeamCountCell = (event) => {
    const eventTeams = teamsByEvent[event.id];
    const actualCount = eventTeams ? eventTeams.length : (event.teamCount || 0);
    const kidsCount = eventTeams ? eventTeams.filter((t) => Boolean(t.isKidsTeam)).length : 0;
    return (
      <div>
        <span>{actualCount}</span>
        {kidsCount > 0 && (
          <div style={styles.kidsCountBadge}>うちキッズ {kidsCount}</div>
        )}
      </div>
    );
  };

  return (
    <div style={styles.eventsContainer}>
      <div style={styles.eventsHeader}>
        <h1 style={styles.title}>
          カリエンテ一覧 <span style={styles.subTitle}>| 本日以降開催分</span>
        </h1>
      </div>

      {/* --- 絞り込みフィルターバー --- */}
      <div style={styles.filterBar}>
        <div style={styles.filterRow}>
          <div style={styles.filterItem}>
            <label style={styles.filterLabel}>開催年:</label>
            <select value={filterYear} onChange={(e) => setFilterYear(e.target.value)} style={styles.select}>
              <option value="all">すべて</option>
              {availableYears.map((year) => (
                <option key={year} value={year}>{year}年</option>
              ))}
            </select>
          </div>

          <div style={styles.filterItem}>
            <label style={styles.filterLabel}>都道府県:</label>
            <select value={filterPrefecture} onChange={(e) => setFilterPrefecture(e.target.value)} style={styles.select}>
              <option value="all">すべて</option>
              {PREFECTURES.map((pref) => (
                <option key={pref} value={pref}>{pref}</option>
              ))}
            </select>
          </div>

          <div style={styles.filterItem}>
            <label style={styles.filterLabel}>代表者・チーム:</label>
            <input
              type="text"
              value={leaderKeyword}
              onChange={(e) => setLeaderKeyword(e.target.value)}
              placeholder="代表者名・LID・チーム名"
              style={styles.searchInput}
            />
          </div>

          <div style={styles.filterItem}>
            <label style={styles.filterLabel}>メンバー:</label>
            <input
              type="text"
              value={memberKeyword}
              onChange={(e) => setMemberKeyword(e.target.value)}
              placeholder="メンバー名・フリガナ・ZIN No"
              style={styles.searchInput}
            />
          </div>

          {hasActiveFilter && (
            <button type="button" onClick={handleResetFilters} style={styles.resetBtn}>
              条件をリセット
            </button>
          )}
        </div>
      </div>

      {/* --- 本日以降開催分のテーブル --- */}
      <div style={styles.tableWrapper}>
        <table style={styles.eventsTable}>
          <thead>
            <tr>
              <th style={styles.th}>カリエンテ名</th>
              <th style={styles.th}>都道府県</th>
              <th style={styles.th}>会場</th>
              <th style={styles.th}>担当講師</th>
              <th style={styles.th}>公開設定</th>
              <th style={styles.th}>チーム数</th>
              <th style={styles.th}>開催日</th>
              <th style={styles.th}>開始時刻</th>
              <th style={styles.th}>終了時刻</th>
              <th style={styles.th}>登録開始</th>
              <th style={styles.th}>登録終了</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="11" style={styles.emptyTd}>読み込み中...</td></tr>
            ) : upcomingEvents.length === 0 ? (
              <tr>
                <td colSpan="11" style={styles.emptyTd}>
                  条件に該当する本日以降のカリエンテはありません。
                </td>
              </tr>
            ) : (
              upcomingEvents.map((event) => {
                const matchedSummary = getMatchedSummary(event.id);
                return (
                  <tr key={event.id} onClick={() => handleRowClick(event.id)} style={styles.clickableRow}>
                    <td style={{ ...styles.td, fontWeight: 'bold' }}>
                      <div>{event.name}</div>
                      {matchedSummary && matchedSummary.length > 0 && (
                        <div style={styles.matchBadgeText}>
                          該当: {matchedSummary.join(' / ')}
                        </div>
                      )}
                    </td>
                    <td style={styles.td}>{event.prefecture || '-'}</td>
                    <td style={styles.td}>{event.location || '-'}</td>
                    <td style={styles.td}>{formatInstructorsLabel(event)}</td>
                    <td style={styles.td}>{event.isPublic ? '✔' : '-'}</td>
                    <td style={styles.td}>{renderTeamCountCell(event)}</td>
                    <td style={styles.td}>{event.eventDate || '-'}</td>
                    <td style={styles.td}>{event.startTime || '-'}</td>
                    <td style={styles.td}>{event.endTime || '-'}</td>
                    <td style={styles.td}>{event.registerStart || '-'}</td>
                    <td style={styles.td}>{event.registerEnd || '-'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* --- 新規作成ボタンエリア --- */}
      <div style={styles.actionArea}>
        <button style={styles.createBtn} onClick={() => setIsModalOpen(true)}>
          <span>📅</span> カリエンテを作成する
        </button>
      </div>

      {/* --- 過去開催分のテーブル --- */}
      <div style={{ marginTop: '40px' }}>
        <h2 style={styles.sectionSubTitle}>過去開催分のカリエンテ一覧</h2>
        <div style={styles.tableWrapper}>
          <table style={styles.eventsTable}>
            <thead>
              <tr>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>カリエンテ名</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>都道府県</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>会場</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>担当講師</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>公開設定</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>チーム数</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>開催日</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>開始時刻</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>終了時刻</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>登録開始</th>
                <th style={{ ...styles.th, backgroundColor: '#cbd5e1' }}>登録終了</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="11" style={styles.emptyTd}>読み込み中...</td></tr>
              ) : pastEvents.length === 0 ? (
                <tr>
                  <td colSpan="11" style={styles.emptyTd}>
                    過去開催分のカリエンテはありません。
                  </td>
                </tr>
              ) : (
                pastEvents.map((event) => {
                  const matchedSummary = getMatchedSummary(event.id);
                  return (
                    <tr key={event.id} onClick={() => handleRowClick(event.id)} style={styles.clickableRow}>
                      <td style={{ ...styles.td, fontWeight: 'bold', color: '#64748b' }}>
                        <div>{event.name}</div>
                        {matchedSummary && matchedSummary.length > 0 && (
                          <div style={styles.matchBadgeText}>
                            該当: {matchedSummary.join(' / ')}
                          </div>
                        )}
                      </td>
                      <td style={styles.td}>{event.prefecture || '-'}</td>
                      <td style={styles.td}>{event.location || '-'}</td>
                      <td style={styles.td}>{formatInstructorsLabel(event)}</td>
                      <td style={styles.td}>{event.isPublic ? '✔' : '-'}</td>
                      <td style={styles.td}>{renderTeamCountCell(event)}</td>
                      <td style={styles.td}>{event.eventDate || '-'}</td>
                      <td style={styles.td}>{event.startTime || '-'}</td>
                      <td style={styles.td}>{event.endTime || '-'}</td>
                      <td style={styles.td}>{event.registerStart || '-'}</td>
                      <td style={styles.td}>{event.registerEnd || '-'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* モーダル部分 */}
      {isModalOpen && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <h2>新規カリエンテ作成</h2>
            <form onSubmit={handleCreateEvent} style={styles.form}>
              <label style={styles.label}>
                カリエンテ名:
                <input type="text" name="name" value={formData.name} onChange={handleChange} required style={styles.input} />
              </label>

              <div style={styles.rowInputs}>
                <label style={styles.label}>
                  都道府県:
                  <select name="prefecture" value={formData.prefecture} onChange={handleChange} style={styles.input}>
                    {PREFECTURES.map((pref) => (
                      <option key={pref} value={pref}>{pref}</option>
                    ))}
                  </select>
                </label>
                <label style={{ ...styles.label, flex: 2 }}>
                  会場:
                  <input type="text" name="location" value={formData.location} onChange={handleChange} placeholder="例: パシフィコ横浜" style={styles.input} />
                </label>
              </div>

              <div style={styles.label}>
                <span>担当講師（ZES / JAMMER・複数選択可）:</span>
                <div style={styles.instructorListBox}>
                  {eligibleInstructors.length === 0 ? (
                    <div style={{ color: '#94a3b8', fontSize: '0.85rem' }}>
                      対象（ZES / JAMMER）の代表者が登録されていません。
                    </div>
                  ) : (
                    eligibleInstructors.map((inst) => {
                      const checked = formData.instructorIds.includes(inst.id);
                      return (
                        <label key={inst.id} style={styles.instructorCheckboxLabel}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleInstructor(inst.id)}
                          />
                          <span>
                            {inst.name}（{inst.role}）
                            {inst.activityName ? ` - ${inst.activityName}` : ''}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <label style={{ ...styles.label, flexDirection: 'row', alignItems: 'center' }}>
                <input type="checkbox" name="isPublic" checked={formData.isPublic} onChange={handleChange} />
                表ページに公開する
              </label>
              <div style={styles.rowInputs}>
                <label style={styles.label}>開催日: <input type="date" name="eventDate" value={formData.eventDate} onChange={handleChange} style={styles.input} /></label>
                <label style={styles.label}>開始: <input type="time" name="startTime" value={formData.startTime} onChange={handleChange} style={styles.input} /></label>
                <label style={styles.label}>終了: <input type="time" name="endTime" value={formData.endTime} onChange={handleChange} style={styles.input} /></label>
              </div>
              <div style={styles.rowInputs}>
                <label style={styles.label}>登録開始日: <input type="date" name="registerStart" value={formData.registerStart} onChange={handleChange} style={styles.input} /></label>
                <label style={styles.label}>登録終了日: <input type="date" name="registerEnd" value={formData.registerEnd} onChange={handleChange} style={styles.input} /></label>
              </div>
              <div>
                <div style={styles.rowInputs}>
                  <label style={styles.label}>
                    メンバー下限数:
                    <input type="number" name="minMembers" value={formData.minMembers} onChange={handleChange} min="1" style={styles.input} />
                  </label>
                  <label style={styles.label}>
                    メンバー上限数:
                    <input type="number" name="maxMembers" value={formData.maxMembers} onChange={handleChange} min="1" style={styles.input} />
                  </label>
                </div>
                <div style={styles.memberNoteText}>※代表者は除く（キッズチームは自動で+1名枠になります）</div>
              </div>
              <div style={styles.modalActions}>
                <button type="button" onClick={() => setIsModalOpen(false)} style={styles.cancelBtn}>キャンセル</button>
                <button type="submit" style={styles.submitBtn}>作成する</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const styles = {
  eventsContainer: { padding: '10px 20px', fontFamily: 'sans-serif' },
  eventsHeader: { marginBottom: '15px' },
  title: { fontSize: '1.5rem', fontWeight: 'bold', color: '#1e293b', margin: 0 },
  subTitle: { fontSize: '1.1rem', color: '#64748b', fontWeight: 'normal' },
  filterBar: { marginBottom: '15px', background: '#f1f5f9', padding: '12px 16px', borderRadius: '8px' },
  filterRow: { display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' },
  filterItem: { display: 'flex', alignItems: 'center', gap: '8px' },
  filterLabel: { fontSize: '0.9rem', fontWeight: 'bold', color: '#334155', whiteSpace: 'nowrap' },
  select: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', fontSize: '0.9rem' },
  searchInput: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', fontSize: '0.9rem', minWidth: '180px' },
  resetBtn: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#475569', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer', marginLeft: 'auto' },
  matchBadgeText: { fontSize: '0.78rem', fontWeight: 'normal', color: '#1e40af', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', padding: '2px 6px', marginTop: '4px', display: 'inline-block', whiteSpace: 'normal' },
  kidsCountBadge: { fontSize: '0.72rem', fontWeight: 'bold', color: '#1d4ed8', backgroundColor: '#dbeafe', border: '1px solid #93c5fd', borderRadius: '4px', padding: '1px 6px', marginTop: '3px', display: 'inline-block' },
  sectionSubTitle: { fontSize: '1.2rem', fontWeight: 'bold', color: '#334155', marginBottom: '10px' },
  tableWrapper: { background: '#ffffff', borderRadius: '12px', border: '1px solid #cbd5e1', overflowX: 'auto', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' },
  eventsTable: { width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' },
  th: { backgroundColor: '#f6b179', color: '#1e293b', padding: '14px 16px', fontWeight: 'bold', whiteSpace: 'nowrap' },
  td: { padding: '16px', borderBottom: '1px solid #f1f5f9', color: '#334155', whiteSpace: 'nowrap' },
  emptyTd: { padding: '30px', textAlign: 'center', color: '#94a3b8' },
  clickableRow: { cursor: 'pointer', transition: 'background-color 0.15s ease' },
  actionArea: { display: 'flex', justifyContent: 'center', margin: '30px 0' },
  createBtn: { backgroundColor: '#f6b179', color: '#1e293b', border: 'none', padding: '12px 36px', borderRadius: '24px', fontSize: '1rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000, padding: '16px', boxSizing: 'border-box' },
  modalContent: { background: '#ffffff', padding: '30px', borderRadius: '12px', width: '540px', maxWidth: '95%', maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box' },
  form: { display: 'flex', flexDirection: 'column', gap: '15px', marginTop: '15px' },
  label: { display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '0.9rem', color: '#334155' },
  input: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' },
  instructorListBox: { border: '1px solid #cbd5e1', borderRadius: '6px', padding: '10px 12px', maxHeight: '150px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', backgroundColor: '#f8fafc' },
  instructorCheckboxLabel: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', color: '#1e293b', cursor: 'pointer' },
  rowInputs: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
  memberNoteText: { fontSize: '0.8rem', color: '#64748b', marginTop: '4px' },
  modalActions: { display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' },
  cancelBtn: { padding: '8px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' },
  submitBtn: { padding: '8px 16px', borderRadius: '6px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }
};

export default EventsPage;