import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { db } from '../config/firebase';
import { doc, getDoc, collection, getDocs } from 'firebase/firestore';

// 共有用URLのベース（表画面のドメインを環境変数 REACT_APP_PUBLIC_SITE_URL で指定）
const PUBLIC_SITE_BASE_URL = (
  process.env.REACT_APP_PUBLIC_SITE_URL || window.location.origin || ''
).replace(/\/+$/, '');

const getOrderNumber = (team) => {
  const raw =
    team.order ??
    team.performanceOrder ??
    team.orderNumber ??
    team.presentationOrder ??
    null;
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
};

const getAssignedSong = (team) => {
  return (
    team.assignedSong ||
    team.selectedSong ||
    team.finalSong ||
    team.songTitle ||
    team.requestedSong1 ||
    '-'
  );
};

const getLeaderDisplay = (team, instructors) => {
  const matched =
    instructors.find(
      (inst) =>
        (team.leaderLid && (inst.lid === team.leaderLid || inst.id === team.leaderLid)) ||
        (team.leaderName && inst.name === team.leaderName)
    ) || null;

  const activityName = (
    team.leaderActivityName ||
    team.activityName ||
    matched?.activityName ||
    ''
  ).trim();
  const leaderName = (team.leaderName || matched?.name || '').trim();

  if (activityName) return activityName;
  return leaderName || '-';
};

const getTeamIntroText = (team) => {
  return (
    team.profileText ||
    team.introduction ||
    team.intro ||
    team.teamProfile ||
    ''
  ).trim();
};

const formatSectionHeading = (rawSection) => {
  const trimmed = (rawSection || '').trim();
  if (!trimmed) return '発表順一覧';
  if (/^第.+部$/.test(trimmed) || /部$/.test(trimmed)) return trimmed;
  return `第${trimmed}部`;
};

const sortVenueNames = (venueNames, primaryVenue = '') => {
  const normalizedPrimary = (primaryVenue || '').trim();
  return [...venueNames].sort((a, b) => {
    if (a === normalizedPrimary && b !== normalizedPrimary) return -1;
    if (b === normalizedPrimary && a !== normalizedPrimary) return 1;
    return a.localeCompare(b, 'ja');
  });
};

const sortSectionKeys = (keys) => {
  return [...keys].sort((a, b) => {
    if (a === '__NONE__') return 1;
    if (b === '__NONE__') return -1;
    const numA = parseInt(a.replace(/[^0-9]/g, ''), 10);
    const numB = parseInt(b.replace(/[^0-9]/g, ''), 10);
    if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
    return a.localeCompare(b, 'ja');
  });
};

// 1会場分のデータ（会場名・会場バー表示用リスト・部ごとのチームグループ）を構築
const buildVenueGroups = (event, orderedTeams) => {
  const eventDefaultVenue = (event.location || '').trim();

  const teamVenueSet = new Set(
    orderedTeams.map((t) => (t.venue || '').trim()).filter(Boolean)
  );

  let orderedVenues = [];
  if (teamVenueSet.size > 0) {
    orderedVenues = sortVenueNames(Array.from(teamVenueSet), eventDefaultVenue);
  } else if (eventDefaultVenue) {
    orderedVenues = [eventDefaultVenue];
  } else {
    orderedVenues = ['未設定'];
  }

  return orderedVenues.map((venueLabel, vIdx) => {
    const venueTeams = orderedTeams.filter((t, tIdx) => {
      const tVenue = (t.venue || '').trim();
      if (tVenue) return tVenue === venueLabel;
      // チーム側に venue が未設定の場合は先頭会場（またはイベント会場）にまとめる
      return vIdx === 0;
    });

    const sectionMap = new Map();
    venueTeams.forEach((team) => {
      const secRaw = (team.section || '').trim();
      const secKey = secRaw || '__NONE__';
      if (!sectionMap.has(secKey)) {
        sectionMap.set(secKey, {
          key: secKey,
          heading: secRaw ? formatSectionHeading(secRaw) : '発表順一覧',
          teams: []
        });
      }
      sectionMap.get(secKey).teams.push(team);
    });

    const sortedSectionKeys = sortSectionKeys(Array.from(sectionMap.keys()));
    const sectionTables = sortedSectionKeys.map((k) => {
      const grp = sectionMap.get(k);
      return {
        ...grp,
        teams: [...grp.teams].sort((a, b) => a._orderNum - b._orderNum)
      };
    });

    const barSections = Array.from(
      new Set(venueTeams.map((t) => (t.section || '').trim()).filter(Boolean))
    );

    return {
      venueName: venueLabel,
      roleLabel: orderedVenues.length >= 2 ? (vIdx === 0 ? 'メイン会場' : 'サブ会場') : '',
      barSections,
      sectionTables
    };
  });
};

const PerformanceOrderSummaryPage = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();

  const [eventSections, setEventSections] = useState([]);
  const [instructors, setInstructors] = useState([]);
  const [selectedEventId, setSelectedEventId] = useState('all');
  const [loading, setLoading] = useState(true);
  const [activeIntroModal, setActiveIntroModal] = useState(null);

  useEffect(() => {
    const fetchSummaryData = async () => {
      try {
        setLoading(true);

        const instSnap = await getDocs(collection(db, 'instructors'));
        const instList = instSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setInstructors(instList);

        let targetEvents = [];
        if (eventId) {
          const singleSnap = await getDoc(doc(db, 'events', eventId));
          if (singleSnap.exists()) {
            targetEvents = [{ id: singleSnap.id, ...singleSnap.data() }];
          }
        } else {
          const evSnap = await getDocs(collection(db, 'events'));
          targetEvents = evSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        }

        const builtSections = [];
        for (const ev of targetEvents) {
          const tSnap = await getDocs(collection(db, 'events', ev.id, 'teams'));
          const rawTeams = tSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

          const ordered = rawTeams
            .map((t) => ({ ...t, _orderNum: getOrderNumber(t) }))
            .filter((t) => t._orderNum !== null)
            .sort((a, b) => a._orderNum - b._orderNum);

          const isConfirmed =
            ev.orderConfirmed === true ||
            ev.isOrderConfirmed === true ||
            (rawTeams.length > 0 && ordered.length === rawTeams.length);

          if (eventId || (ordered.length > 0 && isConfirmed)) {
            const venueGroups = buildVenueGroups(ev, ordered);
            const allVenues = venueGroups
              .map((vg) => vg.venueName)
              .filter((v) => v && v !== '未設定');
            const allSections = Array.from(
              new Set(ordered.map((t) => (t.section || '').trim()).filter(Boolean))
            );

            builtSections.push({
              event: ev,
              teams: ordered,
              venueGroups,
              allVenues,
              allSections
            });
          }
        }

        setEventSections(builtSections);
        if (builtSections.length > 0) {
          setSelectedEventId(builtSections[0].event.id);
        }
      } catch (err) {
        console.error('発表順まとめデータ取得エラー:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchSummaryData();
  }, [eventId]);

  const visibleSections = useMemo(() => {
    if (eventId) return eventSections;
    if (selectedEventId === 'all') return eventSections;
    return eventSections.filter((sec) => sec.event.id === selectedEventId);
  }, [eventId, eventSections, selectedEventId]);

  const getPublicShareUrl = (targetEventId) => {
    return `${PUBLIC_SITE_BASE_URL}/events/${targetEventId}/order-summary`;
  };

  const handleCopyShareUrl = async (targetEventId) => {
    const shareUrl = getPublicShareUrl(targetEventId);
    try {
      await navigator.clipboard.writeText(shareUrl);
      alert(`共有用URLをコピーしました：\n${shareUrl}`);
    } catch (err) {
      console.error('URLコピーエラー:', err);
      alert(`以下のURLをコピーしてください：\n${shareUrl}`);
    }
  };

  const handleCopyShareText = async (section) => {
    const { event, venueGroups, allVenues, allSections } = section;
    const shareUrl = getPublicShareUrl(event.id);
    const lines = [
      `【${event.name || 'イベント'}】発表順のご案内`,
      `開催日: ${event.eventDate || '未定'} / 時間: ${event.startTime || '--:--'} ～ ${event.endTime || '--:--'}`,
      `都道府県: ${event.prefecture || '-'}`,
      `会場: ${allVenues.length > 0 ? allVenues.join(' / ') : '未設定'}`,
      `部: ${allSections.length > 0 ? allSections.join('、 ') : '未設定'}`,
      ''
    ];

    venueGroups.forEach((vg) => {
      if (venueGroups.length >= 2) {
        lines.push(`■ ${vg.venueName}${vg.roleLabel ? `（${vg.roleLabel}）` : ''}`);
      }
      vg.sectionTables.forEach((st) => {
        if (st.key !== '__NONE__') {
          lines.push(`【${st.heading}】`);
        }
        st.teams.forEach((t) => {
          const teamName = t.teamName || t.name || '無題チーム';
          const leaderDisp = getLeaderDisplay(t, instructors);
          const song = getAssignedSong(t);
          const count = t.memberCount ?? t.members?.length ?? 0;
          lines.push(`${t._orderNum} / ${teamName} / ${leaderDisp} / ${song} / ${count}名`);
        });
      });
      lines.push('');
    });

    lines.push(`確認・共有URL: ${shareUrl}`);

    try {
      await navigator.clipboard.writeText(lines.join('\n').trim());
      alert('共有用テキストをコピーしました！');
    } catch (err) {
      console.error('テキストコピーエラー:', err);
      alert('コピーに失敗しました。');
    }
  };

  if (loading) {
    return (
      <div style={styles.pageContainer}>
        <div style={styles.statusBox}>発表順データを読み込んでいます...</div>
      </div>
    );
  }

  return (
    <div style={styles.pageContainer}>
      <div style={styles.topBar}>
        <div>
          <h1 style={styles.pageTitle}>
            {eventId && visibleSections[0]?.event?.name
              ? `${visibleSections[0].event.name} 発表順まとめ`
              : '発表順まとめ'}
          </h1>
          <p style={styles.pageSubtitle}>
            代表者・メンバー共有用の発表順一覧です。
          </p>
        </div>

        <div style={styles.topActions}>
          {!eventId && eventSections.length > 1 && (
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              style={styles.eventSelect}
            >
              <option value="all">すべての確定イベント ({eventSections.length}件)</option>
              {eventSections.map((sec) => (
                <option key={sec.event.id} value={sec.event.id}>
                  {sec.event.name} ({sec.event.eventDate || '日付未定'})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            style={styles.printBtn}
          >
            印刷 / PDF保存
          </button>

          {eventId && (
            <button
              type="button"
              onClick={() => navigate(`/events/${eventId}`)}
              style={styles.backLinkBtn}
            >
              イベント詳細へ戻る
            </button>
          )}
        </div>
      </div>

      {visibleSections.length === 0 ? (
        <div style={styles.emptyCard}>
          表示できる発表順データがありません。
        </div>
      ) : (
        visibleSections.map((sec) => {
          const { event, teams, venueGroups } = sec;
          const shareUrl = getPublicShareUrl(event.id);

          return (
            <div key={event.id} style={styles.sectionCard}>
              <div style={styles.sectionHeader}>
                <div>
                  <h2 style={styles.eventName}>{event.name || '無題のイベント'}</h2>
                  <div style={styles.eventMeta}>
                    <span>開催日: <strong>{event.eventDate || '未定'}</strong></span>
                    <span>時間: <strong>{event.startTime || '--:--'} ～ {event.endTime || '--:--'}</strong></span>
                    <span>都道府県: <strong>{event.prefecture || '-'}</strong></span>
                  </div>
                </div>

                <div style={styles.sectionBtnGroup}>
                  <button
                    type="button"
                    onClick={() => handleCopyShareUrl(event.id)}
                    style={styles.copyUrlBtn}
                  >
                    共有用URLをコピー
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyShareText(sec)}
                    style={styles.copyTextBtn}
                  >
                    共有用テキストをコピー
                  </button>
                </div>
              </div>

              <div style={styles.shareUrlBar}>
                <span style={styles.shareUrlLabel}>共有URL:</span>
                <span style={styles.shareUrlValue}>{shareUrl}</span>
              </div>

              {teams.length === 0 ? (
                <div style={styles.emptyTd}>確定済みの発表順がありません。</div>
              ) : (
                venueGroups.map((vg, vIdx) => (
                  <div
                    key={`${vg.venueName}-${vIdx}`}
                    style={{
                      ...styles.venueBlock,
                      ...(vIdx > 0 ? styles.subVenueBlock : {})
                    }}
                  >
                    {/* 表の上部：会場表示（2か所ある場合はメイン会場＞サブ会場の順で下に表示） */}
                    <div style={styles.venueSectionBox}>
                      <div style={styles.venueSectionRow}>
                        <span style={styles.venueSectionLabel}>会場:</span>
                        <span style={styles.venueBadge}>{vg.venueName}</span>
                        {vg.roleLabel && (
                          <span style={styles.venueRoleBadge}>{vg.roleLabel}</span>
                        )}
                      </div>

                      {vg.barSections.length > 0 && (
                        <div style={styles.venueSectionRow}>
                          <span style={styles.venueSectionLabel}>部:</span>
                          <div style={styles.badgeList}>
                            {vg.barSections.map((s, sIdx) => (
                              <span key={sIdx} style={styles.sectionBadge}>
                                {formatSectionHeading(s)}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 部ごとに分かれた発表順テーブル */}
                    {vg.sectionTables.map((st) => (
                      <div key={st.key} style={styles.partTableBlock}>
                        {st.key !== '__NONE__' && (
                          <h3 style={styles.partHeading}>{st.heading}</h3>
                        )}

                        <div style={styles.tableWrap}>
                          <table style={styles.table}>
                            <thead>
                              <tr>
                                <th style={{ ...styles.th, width: '10%' }}>発表順</th>
                                <th style={{ ...styles.th, width: '20%' }}>チーム名</th>
                                <th style={{ ...styles.th, width: '22%' }}>代表者名（活動名）</th>
                                <th style={{ ...styles.th, width: '24%' }}>使用楽曲</th>
                                <th style={{ ...styles.th, width: '10%' }}>人数</th>
                                <th style={{ ...styles.th, width: '14%' }}>紹介文</th>
                              </tr>
                            </thead>
                            <tbody>
                              {st.teams.map((team) => {
                                const teamName = team.teamName || team.name || '-';
                                const leaderDisp = getLeaderDisplay(team, instructors);
                                const songTitle = getAssignedSong(team);
                                const memberCount = team.memberCount ?? team.members?.length ?? 0;
                                const introText = getTeamIntroText(team);

                                return (
                                  <tr key={team.id} style={styles.tr}>
                                    <td style={styles.tdOrder}>{team._orderNum}</td>
                                    <td style={styles.tdTeamName}>{teamName}</td>
                                    <td style={styles.td}>{leaderDisp}</td>
                                    <td style={styles.td}>{songTitle}</td>
                                    <td style={styles.tdCenter}>{memberCount}名</td>
                                    <td style={styles.tdCenter}>
                                      {introText ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setActiveIntroModal({
                                              teamName,
                                              leaderDisp,
                                              orderNum: team._orderNum,
                                              sectionHeading: st.key !== '__NONE__' ? st.heading : '',
                                              venueName: vg.venueName,
                                              introText
                                            })
                                          }
                                          style={styles.introBtn}
                                        >
                                          紹介文を見る
                                        </button>
                                      ) : (
                                        <span style={styles.unsetText}>-</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
          );
        })
      )}

      {/* 紹介文モーダル */}
      {activeIntroModal && (
        <div
          style={styles.modalOverlay}
          onClick={() => setActiveIntroModal(null)}
        >
          <div
            style={styles.modalBox}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={styles.modalHeader}>
              <div>
                <div style={styles.modalMetaBadges}>
                  <span style={styles.modalOrderBadge}>第{activeIntroModal.orderNum}番</span>
                  {activeIntroModal.sectionHeading && (
                    <span style={styles.modalPartBadge}>{activeIntroModal.sectionHeading}</span>
                  )}
                </div>
                <h3 style={styles.modalTitle}>{activeIntroModal.teamName}</h3>
                <div style={styles.modalLeader}>
                  {activeIntroModal.leaderDisp}
                  {activeIntroModal.venueName && activeIntroModal.venueName !== '未設定'
                    ? ` / ${activeIntroModal.venueName}`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveIntroModal(null)}
                style={styles.modalCloseIconBtn}
                aria-label="閉じる"
              >
                ×
              </button>
            </div>

            <div style={styles.modalBody}>
              {activeIntroModal.introText}
            </div>

            <div style={styles.modalFooter}>
              <button
                type="button"
                onClick={() => setActiveIntroModal(null)}
                style={styles.modalCloseBtn}
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const styles = {
  pageContainer: {
    padding: '24px 32px',
    backgroundColor: '#f8fafc',
    minHeight: '100vh',
    fontFamily: "'Helvetica Neue', Arial, 'Hiragino Kaku Gothic ProN', 'Meiryo', sans-serif",
    color: '#1e293b'
  },
  statusBox: {
    padding: '40px',
    textAlign: 'center',
    color: '#64748b',
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0'
  },
  topBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '16px',
    marginBottom: '20px'
  },
  pageTitle: {
    margin: 0,
    fontSize: '1.6rem',
    fontWeight: 'bold',
    color: '#0f172a'
  },
  pageSubtitle: {
    margin: '4px 0 0 0',
    fontSize: '0.88rem',
    color: '#64748b'
  },
  topActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    flexWrap: 'wrap'
  },
  eventSelect: {
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#ffffff',
    fontSize: '0.88rem'
  },
  printBtn: {
    padding: '8px 14px',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#ffffff',
    color: '#334155',
    fontSize: '0.88rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  backLinkBtn: {
    padding: '8px 14px',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#f1f5f9',
    color: '#334155',
    fontSize: '0.88rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    padding: '40px',
    textAlign: 'center',
    color: '#64748b'
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    border: '1px solid #e2e8f0',
    padding: '24px',
    marginBottom: '24px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
  },
  sectionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: '12px',
    marginBottom: '12px'
  },
  eventName: {
    margin: '0 0 6px 0',
    fontSize: '1.35rem',
    fontWeight: 'bold',
    color: '#0f172a'
  },
  eventMeta: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '16px',
    fontSize: '0.88rem',
    color: '#475569'
  },
  sectionBtnGroup: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap'
  },
  copyUrlBtn: {
    backgroundColor: '#0284c7',
    color: '#ffffff',
    border: 'none',
    padding: '8px 14px',
    borderRadius: '8px',
    fontSize: '0.85rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  copyTextBtn: {
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    padding: '8px 14px',
    borderRadius: '8px',
    fontSize: '0.85rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  shareUrlBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '8px 12px',
    marginBottom: '16px',
    fontSize: '0.82rem'
  },
  shareUrlLabel: {
    fontWeight: 'bold',
    color: '#475569'
  },
  shareUrlValue: {
    color: '#0369a1',
    wordBreak: 'break-all'
  },
  venueBlock: {
    marginTop: '8px'
  },
  subVenueBlock: {
    marginTop: '28px',
    paddingTop: '24px',
    borderTop: '2px dashed #cbd5e1'
  },
  venueSectionBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    backgroundColor: '#fff7ed',
    border: '1px solid #fed7aa',
    borderRadius: '10px',
    padding: '12px 16px',
    marginBottom: '16px'
  },
  venueSectionRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px',
    fontSize: '0.9rem'
  },
  venueSectionLabel: {
    fontWeight: 'bold',
    color: '#9a3412',
    minWidth: '42px'
  },
  badgeList: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px'
  },
  venueBadge: {
    backgroundColor: '#ffffff',
    border: '1px solid #fdba74',
    color: '#7c2d12',
    padding: '3px 12px',
    borderRadius: '999px',
    fontSize: '0.86rem',
    fontWeight: 'bold'
  },
  venueRoleBadge: {
    backgroundColor: '#ffedd5',
    color: '#9a3412',
    padding: '2px 8px',
    borderRadius: '6px',
    fontSize: '0.76rem',
    fontWeight: 'bold'
  },
  sectionBadge: {
    backgroundColor: '#ffffff',
    border: '1px solid #f6b179',
    color: '#1e293b',
    padding: '3px 10px',
    borderRadius: '999px',
    fontSize: '0.82rem',
    fontWeight: 'bold'
  },
  unsetText: {
    color: '#94a3b8',
    fontSize: '0.84rem'
  },
  partTableBlock: {
    marginBottom: '22px'
  },
  partHeading: {
    margin: '0 0 8px 0',
    fontSize: '1.05rem',
    fontWeight: 'bold',
    color: '#0f172a'
  },
  tableWrap: {
    width: '100%',
    overflowX: 'auto'
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.9rem',
    textAlign: 'left'
  },
  th: {
    backgroundColor: '#f6b179',
    color: '#1e293b',
    padding: '12px 14px',
    fontWeight: 'bold',
    whiteSpace: 'nowrap'
  },
  tr: {
    borderBottom: '1px solid #f1f5f9'
  },
  tdOrder: {
    padding: '14px',
    fontWeight: 'bold',
    color: '#ea580c',
    whiteSpace: 'nowrap'
  },
  tdTeamName: {
    padding: '14px',
    fontWeight: 'bold',
    color: '#0f172a'
  },
  td: {
    padding: '14px',
    color: '#334155'
  },
  tdCenter: {
    padding: '14px',
    color: '#334155',
    textAlign: 'center',
    whiteSpace: 'nowrap'
  },
  emptyTd: {
    padding: '32px',
    textAlign: 'center',
    color: '#94a3b8'
  },
  introBtn: {
    backgroundColor: '#ffffff',
    color: '#ea580c',
    border: '1px solid #fdba74',
    borderRadius: '6px',
    padding: '5px 12px',
    fontSize: '0.82rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2000,
    padding: '16px',
    boxSizing: 'border-box'
  },
  modalBox: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    width: '520px',
    maxWidth: '100%',
    maxHeight: '85vh',
    overflowY: 'auto',
    padding: '24px',
    boxShadow: '0 10px 25px rgba(0, 0, 0, 0.2)'
  },
  modalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '12px',
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: '12px',
    marginBottom: '16px'
  },
  modalMetaBadges: {
    display: 'flex',
    gap: '6px',
    marginBottom: '6px'
  },
  modalOrderBadge: {
    display: 'inline-block',
    backgroundColor: '#ffedd5',
    color: '#c2410c',
    fontSize: '0.78rem',
    fontWeight: 'bold',
    padding: '2px 8px',
    borderRadius: '999px'
  },
  modalPartBadge: {
    display: 'inline-block',
    backgroundColor: '#f1f5f9',
    color: '#334155',
    fontSize: '0.78rem',
    fontWeight: 'bold',
    padding: '2px 8px',
    borderRadius: '999px'
  },
  modalTitle: {
    margin: 0,
    fontSize: '1.2rem',
    color: '#0f172a'
  },
  modalLeader: {
    marginTop: '4px',
    fontSize: '0.85rem',
    color: '#64748b'
  },
  modalCloseIconBtn: {
    background: 'none',
    border: 'none',
    fontSize: '1.4rem',
    lineHeight: 1,
    color: '#64748b',
    cursor: 'pointer',
    padding: '2px 6px'
  },
  modalBody: {
    fontSize: '0.95rem',
    lineHeight: 1.75,
    color: '#334155',
    whiteSpace: 'pre-wrap',
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '14px'
  },
  modalFooter: {
    display: 'flex',
    justifyContent: 'flex-end',
    marginTop: '18px'
  },
  modalCloseBtn: {
    backgroundColor: '#1e293b',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '8px 20px',
    fontSize: '0.88rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  }
};

export default PerformanceOrderSummaryPage;