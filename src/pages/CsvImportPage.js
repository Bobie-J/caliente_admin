import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { db } from '../config/firebase';
import { collection, writeBatch, doc } from 'firebase/firestore';

const parseBoolean = (val) => {
  if (val === undefined || val === null) return false;
  const s = String(val).trim().toLowerCase();
  return ['true', '1', '○', '〇', '◯', 'はい', 'yes', 'y', 'check', 'checked', '済', '確認済', '確認済み'].includes(s);
};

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

const normalizeDateStr = (dateStr) => {
  if (!dateStr) return '';
  const match = String(dateStr).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!match) return String(dateStr).trim();
  return `${match[1]}-${String(match[2]).padStart(2, '0')}-${String(match[3]).padStart(2, '0')}`;
};

const isAdultByBirthDate = (birthDateStr) => {
  const birth = parseLocalDate(birthDateStr);
  if (!birth) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age >= 18;
};

const SAMPLE_LEADER_CSV = [
  'LID,区分,活動名,活動名カナ,代表者名,代表者カナ,18歳以下チェック,生年月日,保護者名,18歳以下管理者チェック,メールアドレス,ZIN No',
  'L00012,ZIN,Studio A,スタジオエー,山田 太郎,ヤマダ タロウ,FALSE,,,FALSE,yamada@example.com,123456',
  'L00013,ZES,Team B,チームビー,佐藤 花子,サトウ ハナコ,FALSE,,,FALSE,sato@example.com,234567',
  'L00014,JAMMER,Dance Kids,ダンスキッズ,鈴木 次郎,スズキ ジロウ,TRUE,2012-05-10,鈴木 一郎,TRUE,suzuki@example.com,345678'
].join('\r\n');

const CsvImportPage = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();

  const [leaderCsvData, setLeaderCsvData] = useState([]);
  const [leaderFileName, setLeaderFileName] = useState('');
  const [uploadingLeaders, setUploadingLeaders] = useState(false);

  // 曲インポート用の状態
  const [songCsvData, setSongCsvData] = useState([]);
  const [songFileName, setSongFileName] = useState('');
  const [uploadingSongs, setUploadingSongs] = useState(false);

  // 汎用的なCSV/TSVパース関数
  const parseGenericCSV = (text, type) => {
    const cleanText = text.replace(/^\uFEFF/, '').trim();
    const lines = cleanText.split(/\r\n|\n/);
    if (lines.length < 2) return [];

    const firstLine = lines[0];
    const delimiter = firstLine.includes('\t') ? '\t' : ',';
    const headers = firstLine.split(delimiter).map((h) => h.trim().replace(/^["']|["']$/g, ''));

    const result = [];
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const values = lines[i].split(delimiter).map((v) => v.trim().replace(/^["']|["']$/g, ''));
      const row = {};

      headers.forEach((header, index) => {
        const val = values[index] || '';
        const h = header.toLowerCase().replace(/\s+/g, '');

        if (type === 'leader') {
          if (h === 'lid' || h.includes('lid')) {
            row.lid = val;
          } else if (h.includes('区分') || h === 'role' || h.includes('ロール')) {
            row.role = val || 'ZIN';
          } else if (h.includes('活動名カナ') || h.includes('活動名フリガナ') || h.includes('activitynamekana')) {
            row.activityNameKana = val;
          } else if (h.includes('活動名') || h.includes('activityname')) {
            row.activityName = val;
          } else if (
            h.includes('代表者カナ') ||
            h.includes('代表者フリガナ') ||
            h.includes('namekana') ||
            h.includes('フリガナ') ||
            h.includes('ふりがな') ||
            h.includes('kana')
          ) {
            row.nameKana = val;
          } else if (h.includes('代表者名') || h.includes('氏名') || h === 'name') {
            row.name = val;
          } else if (
            h.includes('管理者チェック') ||
            h.includes('照合') ||
            h.includes('coresystemchecked') ||
            h.includes('admincheck')
          ) {
            row.coreSystemChecked = parseBoolean(val);
          } else if (h.includes('18歳以下') || h.includes('under18') || h.includes('isunder18')) {
            row.isUnder18 = parseBoolean(val);
          } else if (h.includes('生年月日') || h.includes('誕生日') || h.includes('birthdate') || h.includes('birthday')) {
            row.birthDate = normalizeDateStr(val);
          } else if (h.includes('保護者') || h.includes('guardian')) {
            row.guardianName = val;
          } else if (h.includes('email') || h.includes('メール') || h.includes('アドレス')) {
            row.email = val;
          } else if (h.includes('zin') || h.includes('会員') || h.includes('memberno') || h.includes('no')) {
            row.memberNo = val;
          }
        } else if (type === 'song') {
          if (h.includes('zin') || h.includes('mm') || h.includes('zinormm')) row.zinOrMm = val;
          else if (h.includes('disc') || h.includes('ディスク')) row.discNo = val;
          else if (h.includes('曲名') || h.includes('title') || h.includes('song')) row.title = val;
          else if (h.includes('ジャンル') || h.includes('genre')) row.genre = val;
          else if (h.includes('長さ') || h.includes('time') || h.includes('duration') || h.includes('mmss')) row.duration = val;
        }
      });

      result.push(row);
    }
    return result;
  };

  // --- サンプルCSVダウンロード ---
  const handleDownloadSampleLeaderCsv = () => {
    const bom = '\uFEFF';
    const blob = new Blob([bom + SAMPLE_LEADER_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'sample_instructors.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // --- 代表者インポート ---
  const handleLeaderFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setLeaderFileName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      setLeaderCsvData(parseGenericCSV(evt.target.result, 'leader'));
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleImportLeaders = async () => {
    if (leaderCsvData.length === 0) return alert('登録する代表者データがありません');

    try {
      setUploadingLeaders(true);
      const batch = writeBatch(db);
      const instructorsRef = collection(db, 'instructors');
      const todayStr = new Date().toISOString().split('T')[0];
      let validCount = 0;

      leaderCsvData.forEach((item) => {
        if (!item.lid) return;
        validCount += 1;
        const docRef = doc(instructorsRef, item.lid);
        const kanaVal = item.nameKana || '';
        const birthDateVal = item.birthDate || '';
        const finalIsUnder18 = isAdultByBirthDate(birthDateVal) ? false : Boolean(item.isUnder18);
        const coreChecked = Boolean(item.coreSystemChecked);

        batch.set(
          docRef,
          {
            lid: item.lid,
            role: item.role || 'ZIN',
            activityName: item.activityName || '',
            activityNameKana: item.activityNameKana || '',
            name: item.name || '',
            nameKana: kanaVal,
            kana: kanaVal,
            isUnder18: finalIsUnder18,
            birthDate: birthDateVal,
            guardianName: finalIsUnder18 ? (item.guardianName || '') : '',
            coreSystemChecked: coreChecked,
            coreSystemCheckedAt: coreChecked ? todayStr : '',
            email: item.email || '',
            memberNo: item.memberNo || '',
            createdAt: todayStr,
            updatedAt: todayStr
          },
          { merge: true }
        );
      });

      await batch.commit();
      alert(`${validCount} 件の代表者データを登録・更新しました！`);
      setLeaderCsvData([]);
      setLeaderFileName('');
    } catch (error) {
      console.error('代表者登録エラー:', error);
      alert('代表者の登録に失敗しました。');
    } finally {
      setUploadingLeaders(false);
    }
  };

  // --- 曲情報インポート ---
  const handleSongFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setSongFileName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      setSongCsvData(parseGenericCSV(evt.target.result, 'song'));
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleImportSongs = async () => {
    if (songCsvData.length === 0) return alert('登録する曲データがありません');

    try {
      setUploadingSongs(true);
      const batch = writeBatch(db);
      const songsRef = collection(db, 'songs');
      const today = new Date().toISOString().split('T')[0];

      songCsvData.forEach((item) => {
        const newDocRef = doc(songsRef);
        batch.set(newDocRef, {
          zinOrMm: item.zinOrMm || '',
          discNo: item.discNo || '',
          title: item.title || '無題の曲',
          genre: item.genre || '',
          duration: item.duration || '',
          createdAt: today,
          updatedAt: today
        });
      });

      await batch.commit();
      alert(`${songCsvData.length} 件の曲データを一括登録しました！`);
      setSongCsvData([]);
      setSongFileName('');
    } catch (error) {
      console.error('曲登録エラー:', error);
      alert('曲の登録に失敗しました。');
    } finally {
      setUploadingSongs(false);
    }
  };

  return (
    <div style={styles.container}>
      <button onClick={() => navigate(`/events/${eventId}`)} style={styles.backBtn}>
        ← イベント詳細に戻る
      </button>

      <h1 style={styles.pageTitle}>CSVデータ一括移行・登録</h1>

      {/* 1. 代表者情報インポート */}
      <div style={styles.card}>
        <div style={styles.sectionHeaderRow}>
          <h2 style={styles.sectionTitle}>1. 代表者情報のインポート</h2>
          <button type="button" onClick={handleDownloadSampleLeaderCsv} style={styles.sampleBtn}>
            📥 サンプルCSVをダウンロード
          </button>
        </div>
        <p style={styles.desc}>
          対象項目: <code>LID</code>, <code>区分</code>, <code>活動名</code>, <code>活動名カナ</code>, <code>代表者名</code>, <code>代表者カナ</code>, <code>18歳以下チェック</code>, <code>生年月日</code>, <code>保護者名</code>, <code>18歳以下管理者チェック</code>, <code>メールアドレス</code>, <code>ZIN No</code>
        </p>

        <div style={styles.fileInputBox}>
          <input type="file" accept=".csv,.txt" onChange={handleLeaderFileUpload} />
          {leaderFileName && <p style={{ marginTop: '8px', fontSize: '0.85rem' }}>選択中: <strong>{leaderFileName}</strong></p>}
        </div>

        {leaderCsvData.length > 0 && (
          <div style={{ marginTop: '15px' }}>
            <p style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>プレビュー（{leaderCsvData.length} 件）</p>
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>LID</th>
                    <th style={styles.th}>区分</th>
                    <th style={styles.th}>活動名</th>
                    <th style={styles.th}>活動名カナ</th>
                    <th style={styles.th}>代表者名</th>
                    <th style={styles.th}>代表者カナ</th>
                    <th style={styles.th}>18歳以下</th>
                    <th style={styles.th}>生年月日</th>
                    <th style={styles.th}>保護者名</th>
                    <th style={styles.th}>管理者チェック</th>
                    <th style={styles.th}>Email</th>
                    <th style={styles.th}>ZIN No</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderCsvData.map((row, idx) => (
                    <tr key={idx} style={styles.tr}>
                      <td style={{ ...styles.td, fontWeight: 'bold' }}>{row.lid}</td>
                      <td style={styles.td}>{row.role || 'ZIN'}</td>
                      <td style={styles.td}>{row.activityName || '-'}</td>
                      <td style={styles.td}>{row.activityNameKana || '-'}</td>
                      <td style={styles.td}>{row.name || '-'}</td>
                      <td style={styles.td}>{row.nameKana || '-'}</td>
                      <td style={styles.td}>{row.isUnder18 ? '○' : '-'}</td>
                      <td style={styles.td}>{row.birthDate || '-'}</td>
                      <td style={styles.td}>{row.guardianName || '-'}</td>
                      <td style={styles.td}>{row.coreSystemChecked ? '確認済' : '-'}</td>
                      <td style={styles.td}>{row.email || '-'}</td>
                      <td style={styles.td}>{row.memberNo || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={handleImportLeaders} disabled={uploadingLeaders} style={styles.importBtn}>
              {uploadingLeaders ? '登録中...' : `${leaderCsvData.length} 件の代表者を登録実行`}
            </button>
          </div>
        )}
      </div>

      {/* 2. 曲情報インポート */}
      <div style={styles.card}>
        <h2 style={styles.sectionTitle}>2. 曲情報のインポート</h2>
        <p style={styles.desc}>
          対象項目: <code>ZINorMM</code>, <code>DiscNo</code>, <code>曲名</code>, <code>ジャンル</code>, <code>曲の長さ(MM:SS)</code>
        </p>

        <div style={styles.fileInputBox}>
          <input type="file" accept=".csv,.txt" onChange={handleSongFileUpload} />
          {songFileName && <p style={{ marginTop: '8px', fontSize: '0.85rem' }}>選択中: <strong>{songFileName}</strong></p>}
        </div>

        {songCsvData.length > 0 && (
          <div style={{ marginTop: '15px' }}>
            <p style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>プレビュー（{songCsvData.length} 件）</p>
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>ZIN / MM</th>
                    <th style={styles.th}>DiscNo</th>
                    <th style={styles.th}>曲名</th>
                    <th style={styles.th}>ジャンル</th>
                    <th style={styles.th}>曲の長さ</th>
                  </tr>
                </thead>
                <tbody>
                  {songCsvData.map((row, idx) => (
                    <tr key={idx} style={styles.tr}>
                      <td style={{ ...styles.td, fontWeight: 'bold' }}>{row.zinOrMm}</td>
                      <td style={styles.td}>{row.discNo}</td>
                      <td style={{ ...styles.td, fontWeight: 'bold', color: '#2563eb' }}>{row.title}</td>
                      <td style={styles.td}>{row.genre}</td>
                      <td style={styles.td}>{row.duration}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={handleImportSongs} disabled={uploadingSongs} style={styles.importBtn}>
              {uploadingSongs ? '登録中...' : `${songCsvData.length} 件の曲データを登録実行`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

const styles = {
  container: { padding: '20px 30px', backgroundColor: '#f8fafc', minHeight: '100vh', fontFamily: 'sans-serif', boxSizing: 'border-box', overflowX: 'hidden' },
  backBtn: { marginBottom: '15px', padding: '6px 14px', cursor: 'pointer', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#ffffff', fontSize: '0.85rem', color: '#475569' },
  pageTitle: { fontSize: '1.6rem', margin: '0 0 20px 0', color: '#0f172a' },
  card: { background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '24px', marginBottom: '25px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' },
  sectionHeaderRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '8px' },
  sectionTitle: { fontSize: '1.2rem', margin: 0, color: '#1e293b' },
  sampleBtn: { padding: '6px 14px', backgroundColor: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: '6px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' },
  desc: { color: '#64748b', fontSize: '0.88rem', margin: '0 0 15px 0', lineHeight: '1.6' },
  fileInputBox: { border: '2px dashed #cbd5e1', borderRadius: '8px', padding: '16px', textAlign: 'center', background: '#f8fafc' },
  importBtn: { marginTop: '15px', padding: '10px 20px', backgroundColor: '#10b981', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.9rem', cursor: 'pointer' },
  tableWrapper: { maxHeight: '280px', overflowX: 'auto', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '6px', marginTop: '8px' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' },
  th: { backgroundColor: '#f1f5f9', padding: '8px 12px', textAlign: 'left', position: 'sticky', top: 0, whiteSpace: 'nowrap' },
  tr: { borderBottom: '1px solid #f1f5f9' },
  td: { padding: '8px 12px', whiteSpace: 'nowrap', color: '#334155' }
};

export default CsvImportPage;