import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import emailjs from '@emailjs/browser';
import { db } from '../config/firebase';
import {
  doc,
  getDoc,
  updateDoc,
  collection,
  getDocs,
  addDoc,
  deleteDoc,
  increment,
  serverTimestamp
} from 'firebase/firestore';

const EMAILJS_TEMPLATE_IDS = {
  performanceOrder:
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID_PERFORMANCE_ORDER ||
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID ||
    ''
};

const PREFECTURES = [
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県',
  '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県',
  '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県',
  '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', 'その他'
];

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

const calcAgeOnDate = (birthDateStr, referenceDateStr) => {
  const birth = parseLocalDate(birthDateStr);
  if (!birth) return null;
  const refDate = parseLocalDate(referenceDateStr) || (() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  })();

  let age = refDate.getFullYear() - birth.getFullYear();
  const monthDiff = refDate.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && refDate.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age;
};

const createEmptyMember = (isUnder18Default = false) => ({
  memberNo: '',
  name: '',
  kana: '',
  isUnder18: isUnder18Default,
  birthDate: '',
  guardianName: ''
});

const createMembersByCount = (count, isUnder18Default = false) => {
  const safeCount = Math.max(1, Number(count) || 1);
  return Array.from({ length: safeCount }, () => createEmptyMember(isUnder18Default));
};

const getEventMemberLimits = (ev, isKidsTeam = false) => {
  const minRaw = Number(ev?.minMembers);
  const maxRaw = Number(ev?.maxMembers);
  const baseMin = Number.isFinite(minRaw) && minRaw >= 0 ? Math.floor(minRaw) : 1;
  const baseMax =
    Number.isFinite(maxRaw) && maxRaw >= baseMin ? Math.floor(maxRaw) : 15;
  // キッズチームは代表者を人数に含めないため、メンバー枠を +1 する
  return isKidsTeam
    ? { minMembers: baseMin + 1, maxMembers: baseMax + 1 }
    : { minMembers: baseMin, maxMembers: baseMax };
};

const createEmptySongInput = () => ({
  cdType: '',
  discNo: '',
  title: '',
  genre: ''
});

const normalizeTeamName = (name = '') => String(name).trim().toLowerCase();

const getTeamOrderNumber = (team) => {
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

function SongInputBlock({ label, value, onChange }) {
  return (
    <div style={styles.songSelectGroup}>
      <div style={styles.songCardHeader}>
        <label style={styles.labelRow}>
          <span>{label}</span>
          <span style={styles.required}>*</span>
        </label>
      </div>

      <div style={styles.rowInputs}>
        <div style={{ ...styles.searchField, flex: '0 1 130px' }}>
          <span style={styles.searchLabel}>CD *</span>
          <select
            value={value.cdType}
            onChange={(e) => onChange({ ...value, cdType: e.target.value })}
            required
            style={styles.input}
          >
            <option value="">-- 選択 --</option>
            <option value="ZIN">ZIN</option>
            <option value="MM">MM</option>
            <option value="その他">その他</option>
          </select>
        </div>

        <div style={{ ...styles.searchField, flex: '0 1 140px' }}>
          <span style={styles.searchLabel}>CDのNo *</span>
          <input
            type="text"
            value={value.discNo}
            onChange={(e) => onChange({ ...value, discNo: e.target.value })}
            placeholder="例: 112"
            required
            style={styles.input}
          />
        </div>

        <div style={{ ...styles.searchField, flex: '1 1 200px' }}>
          <span style={styles.searchLabel}>希望楽曲名 *</span>
          <input
            type="text"
            value={value.title}
            onChange={(e) => onChange({ ...value, title: e.target.value })}
            placeholder="曲名を入力してください"
            required
            style={styles.input}
          />
        </div>

        <div style={{ ...styles.searchField, flex: '1 1 160px' }}>
          <span style={styles.searchLabel}>ジャンル *</span>
          <input
            type="text"
            value={value.genre}
            onChange={(e) => onChange({ ...value, genre: e.target.value })}
            placeholder="例: Salsa, Reggaeton"
            required
            style={styles.input}
          />
        </div>
      </div>
    </div>
  );
}

const EventDetailPage = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();

  const [eventData, setEventData] = useState(null);
  const [teams, setTeams] = useState([]);
  const [selectedTeamIds, setSelectedTeamIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notifyingOrder, setNotifyingOrder] = useState(false);
  const [confirmingOrder, setConfirmingOrder] = useState(false);

  const [teamSearchKeyword, setTeamSearchKeyword] = useState('');

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState({
    name: '', prefecture: '東京都', location: '', isPublic: true,
    eventDate: '', startTime: '', endTime: '', registerStart: '', registerEnd: '',
    minMembers: 1, maxMembers: 9, instructorIds: []
  });

  const [isAddTeamModalOpen, setIsAddTeamModalOpen] = useState(false);
  const [instructors, setInstructors] = useState([]);
  const [songs, setSongs] = useState([]);
  const [instructorTemplates, setInstructorTemplates] = useState([]);

  const [selectedLid, setSelectedLid] = useState('');
  const [instructorSearchKeyword, setInstructorSearchKeyword] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const [teamName, setTeamName] = useState('');
  const [teamKana, setTeamKana] = useState('');
  const [isKidsTeam, setIsKidsTeam] = useState(false);
  const [members, setMembers] = useState([createEmptyMember()]);
  const [profileText, setProfileText] = useState('');
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);

  const [song1, setSong1] = useState(createEmptySongInput());
  const [song2, setSong2] = useState(createEmptySongInput());
  const [song3, setSong3] = useState(createEmptySongInput());
  const [photographer, setPhotographer] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submittingTeam, setSubmittingTeam] = useState(false);

  const [editingTeam, setEditingTeam] = useState(null);
  const [editSong1, setEditSong1] = useState(createEmptySongInput());
  const [editSong2, setEditSong2] = useState(createEmptySongInput());
  const [editSong3, setEditSong3] = useState(createEmptySongInput());
  const [savingEditTeam, setSavingEditTeam] = useState(false);

  const summaryPageUrl = `https://www.zumbafc.com/events/${eventId}/order-summary`;

  const fetchEventAndTeams = async () => {
    try {
      setLoading(true);

      const eventDocRef = doc(db, 'events', eventId);
      const eventSnap = await getDoc(eventDocRef);

      if (eventSnap.exists()) {
        setEventData({ id: eventSnap.id, ...eventSnap.data() });
      }

      const teamsRef = collection(db, 'events', eventId, 'teams');
      const teamsSnap = await getDocs(teamsRef);
      const teamList = teamsSnap.docs.map((d) => ({
        id: d.id,
        ...d.data()
      }));
      setTeams(teamList);
      setSelectedTeamIds((prev) => {
        if (prev.length === 0) return teamList.map((t) => t.id);
        const validIds = new Set(teamList.map((t) => t.id));
        return prev.filter((id) => validIds.has(id));
      });

      const instSnap = await getDocs(collection(db, 'instructors'));
      setInstructors(instSnap.docs.map((d) => ({ id: d.id, ...d.data() })));

      const songSnap = await getDocs(collection(db, 'songs'));
      setSongs(songSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (error) {
      console.error('データ取得エラー:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEventAndTeams();
  }, [eventId]);

  useEffect(() => {
    if (!selectedLid) {
      setInstructorTemplates([]);
      return;
    }
    const fetchTemplates = async () => {
      try {
        const tSnap = await getDocs(collection(db, 'instructors', selectedLid, 'teams'));
        setInstructorTemplates(tSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        console.error('テンプレート取得エラー:', err);
      }
    };
    fetchTemplates();
  }, [selectedLid]);

  const { minMembers, maxMembers } = getEventMemberLimits(eventData, isKidsTeam);
  const editLimits = getEventMemberLimits(eventData, Boolean(editingTeam?.isKidsTeam));
  const eventDateStr = eventData?.eventDate || eventData?.date || '';
  const selectedLeaderObj = instructors.find((i) => (i.lid || i.id) === selectedLid);

  const eligibleInstructors = instructors.filter((inst) =>
    ['ZES', 'JAMMER'].includes(inst.role)
  );

  const orderedTeams = teams
    .map((t) => ({ ...t, _orderNum: getTeamOrderNumber(t) }))
    .filter((t) => t._orderNum !== null)
    .sort((a, b) => a._orderNum - b._orderNum);

  const isOrderApproved = Boolean(
    eventData?.orderConfirmed === true || eventData?.isOrderConfirmed === true
  );
  const isOrderDecided = isOrderApproved;

  const handleApproveOrderReady = async () => {
    if (confirmingOrder || isOrderApproved) return;

    if (
      !window.confirm(
        'ZES / JAMMERによる発表順・部・楽曲の編集を終了し、順番を確定させますか？\n承認後は担当講師画面での編集ができなくなります。'
      )
    ) {
      return;
    }

    try {
      setConfirmingOrder(true);
      await updateDoc(doc(db, 'events', eventId), {
        orderConfirmed: true,
        isOrderConfirmed: true,
        orderStatus: 'approved',
        orderConfirmedAt: serverTimestamp()
      });
      await fetchEventAndTeams();
      alert('発表順が確定しました！\n担当講師の編集はロックされました。');
    } catch (err) {
      console.error('発表順承認エラー:', err);
      alert('承認処理に失敗しました。通信状況をご確認ください。');
    } finally {
      setConfirmingOrder(false);
    }
  };

  const handleUnlockOrderForAdjustment = async () => {
    if (confirmingOrder || !isOrderApproved) return;

    if (
      !window.confirm(
        '発表順の承認を解除して、ZES / JAMMERが再度調整・編集できるようにしますか？'
      )
    ) {
      return;
    }

    try {
      setConfirmingOrder(true);
      await updateDoc(doc(db, 'events', eventId), {
        orderConfirmed: false,
        isOrderConfirmed: false,
        orderStatus: 'draft',
        orderConfirmedAt: null,
        orderApprovedAt: null,
        approvedAt: null
      });
      await fetchEventAndTeams();
      alert('承認を解除しました。担当講師画面で再調整が可能になっています。');
    } catch (err) {
      console.error('承認解除エラー:', err);
      alert('承認解除に失敗しました。');
    } finally {
      setConfirmingOrder(false);
    }
  };

  const resolvedInstructors =
    Array.isArray(eventData?.assignedInstructors) && eventData.assignedInstructors.length > 0
      ? eventData.assignedInstructors.map((inst) => {
          const matched = instructors.find(
            (i) => i.id === inst.id || (inst.lid && i.lid === inst.lid)
          );
          return { ...matched, ...inst, email: inst.email || matched?.email || '' };
        })
      : instructors.filter((inst) => (eventData?.instructorIds || []).includes(inst.id));

  const normalizedTeamSearchKw = teamSearchKeyword.trim().toLowerCase();
  const displayedTeams = teams.filter((team) => {
    if (!normalizedTeamSearchKw) return true;
    const tName = (team.teamName || team.name || '').toLowerCase();
    const tKana = (team.kana || '').toLowerCase();
    const leaderName = (team.leaderName || '').toLowerCase();
    const leaderLid = (team.leaderLid || '').toLowerCase();
    const photographerText = (team.photographer || '').toLowerCase();
    const songsText = `${team.requestedSong1 || ''} ${team.requestedSong2 || ''} ${team.requestedSong3 || ''}`.toLowerCase();
    const matchMember = (team.members || []).some(
      (m) =>
        (m.name || '').toLowerCase().includes(normalizedTeamSearchKw) ||
        (m.kana || '').toLowerCase().includes(normalizedTeamSearchKw) ||
        (m.memberNo || '').toLowerCase().includes(normalizedTeamSearchKw) ||
        (m.guardianName || '').toLowerCase().includes(normalizedTeamSearchKw)
    );

    return (
      tName.includes(normalizedTeamSearchKw) ||
      tKana.includes(normalizedTeamSearchKw) ||
      leaderName.includes(normalizedTeamSearchKw) ||
      leaderLid.includes(normalizedTeamSearchKw) ||
      photographerText.includes(normalizedTeamSearchKw) ||
      songsText.includes(normalizedTeamSearchKw) ||
      matchMember
    );
  });

  const handleToggleTeamCheck = (teamId) => {
    setSelectedTeamIds((prev) =>
      prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId]
    );
  };

  const targetListForBulk = displayedTeams.length > 0 ? displayedTeams : teams;
  const allTargetChecked =
    targetListForBulk.length > 0 &&
    targetListForBulk.every((t) => selectedTeamIds.includes(t.id));

  const handleToggleSelectAllTeams = () => {
    const ids = targetListForBulk.map((t) => t.id);
    if (allTargetChecked) {
      setSelectedTeamIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedTeamIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleOpenSummaryPage = () => {
    if (!isOrderDecided) return;
    window.open(summaryPageUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopySummaryUrl = async () => {
    if (!isOrderDecided) return;
    try {
      await navigator.clipboard.writeText(summaryPageUrl);
      alert('発表順まとめページのURLをコピーしました！\n代表者やメンバーへの共有にご利用ください。');
    } catch (err) {
      console.error('URLコピーエラー:', err);
      alert(`以下のURLをコピーしてください：\n${summaryPageUrl}`);
    }
  };

  const handleNotifyPerformanceOrder = async (templateKey = 'performanceOrder') => {
    if (!isOrderDecided || notifyingOrder) return;

    const checkedTeams = teams.filter((t) => selectedTeamIds.includes(t.id));
    if (checkedTeams.length === 0) {
      return alert('メールを送信するチームにチェックを入れてください。');
    }

    const serviceId = process.env.REACT_APP_EMAILJS_SERVICE_ID || '';
    const templateId = EMAILJS_TEMPLATE_IDS[templateKey] || '';
    const publicKey = process.env.REACT_APP_EMAILJS_PUBLIC_KEY || '';

    if (!serviceId || !templateId || !publicKey) {
      return alert(
        'EmailJSの環境変数（REACT_APP_EMAILJS_SERVICE_ID / REACT_APP_EMAILJS_TEMPLATE_ID_PERFORMANCE_ORDER / REACT_APP_EMAILJS_PUBLIC_KEY）を確認してください。'
      );
    }

    const recipientMap = new Map();

    checkedTeams.forEach((t) => {
      let email = (t.leaderEmail || t.email || '').trim();
      let name = (t.leaderName || '').trim();

      if (t.leaderLid) {
        const found = instructors.find((i) => (i.lid || i.id) === t.leaderLid);
        if (!email && found?.email) email = found.email.trim();
        if (!name && found?.name) name = found.name.trim();
      }

      if (email && !recipientMap.has(email)) {
        recipientMap.set(email, { email, name: name || '代表者' });
      }
    });

    const recipients = Array.from(recipientMap.values());

    if (recipients.length === 0) {
      return alert('チェックしたチームの代表者メールアドレスが見つかりませんでした。');
    }

    const orderListText = orderedTeams
      .map((t) => {
        const tName = t.teamName || t.name || '無題チーム';
        const venuePart = [t.venue, t.section].filter(Boolean).join(' / ');
        return `第${t._orderNum}番: ${tName}（代表: ${t.leaderName || '-'}${venuePart ? ` / ${venuePart}` : ''}）`;
      })
      .join('\n');

    const instructorListText =
      resolvedInstructors
        .map((inst) => `${inst.name}${inst.role ? ` (${inst.role})` : ''}`)
        .join('、 ') || '未設定';

    const checkedTeamNames = checkedTeams
      .map((t) => t.teamName || t.name || '無題チーム')
      .join('、 ');

    if (
      !window.confirm(
        `選択中（${checkedTeams.length}チーム: ${checkedTeamNames}）の代表者へ発表順通知メールを送信しますか？\n\n送信先（${recipients.length}件）:\n` +
          recipients.map((r) => `${r.name} <${r.email}>`).join('\n')
      )
    ) {
      return;
    }

    try {
      setNotifyingOrder(true);

      for (const recipient of recipients) {
        await emailjs.send(
          serviceId,
          templateId,
          {
            to_email: recipient.email,
            recipient_name: recipient.name,
            event_name: eventData.name || '',
            event_date: eventData.eventDate || '',
            event_time: `${eventData.startTime || ''} ～ ${eventData.endTime || ''}`,
            event_location: `${eventData.prefecture || ''} ${eventData.location || ''}`.trim(),
            instructors: instructorListText,
            performance_order_list: orderListText,
            verify_url: summaryPageUrl
          },
          publicKey
        );
      }

      await updateDoc(doc(db, 'events', eventId), {
        orderNotifiedAt: serverTimestamp()
      });

      alert(`選択した${checkedTeams.length}チームの代表者（計${recipients.length}件）へ発表順メールを送信しました！`);
      fetchEventAndTeams();
    } catch (error) {
      console.error('発表順メール送信エラー:', error);
      alert('メール送信に失敗しました。EmailJSの設定やコンソールログをご確認ください。');
    } finally {
      setNotifyingOrder(false);
    }
  };

  const handleToggleAddKidsTeam = (checked) => {
    setIsKidsTeam(checked);
    const nextLimits = getEventMemberLimits(eventData, checked);
    setMembers((prev) => {
      let next = checked ? prev.map((m) => ({ ...m, isUnder18: true })) : [...prev];
      if (next.length < nextLimits.minMembers) {
        const padCount = nextLimits.minMembers - next.length;
        next = [
          ...next,
          ...Array.from({ length: padCount }, () => createEmptyMember(checked))
        ];
      }
      return next;
    });
  };

  const clearTeamAndMembers = () => {
    setSelectedTemplateId('');
    setTeamName('');
    setTeamKana('');
    setIsKidsTeam(false);
    setProfileText('');
    const baseLimits = getEventMemberLimits(eventData, false);
    setMembers(createMembersByCount(baseLimits.minMembers));
  };

  const handleSelectTemplate = (e) => {
    const tId = e.target.value;
    if (!tId) {
      clearTeamAndMembers();
      return;
    }

    setSelectedTemplateId(tId);
    setSaveAsTemplate(false);
    const targetT = instructorTemplates.find((t) => t.id === tId);
    if (!targetT) return;

    const templateIsKids = Boolean(targetT.isKidsTeam);
    setIsKidsTeam(templateIsKids);
    const nextLimits = getEventMemberLimits(eventData, templateIsKids);

    setTeamName(targetT.teamName || targetT.name || '');
    setTeamKana(targetT.kana || '');
    setProfileText(String(targetT.profileText || '').slice(0, 150));

    if (Array.isArray(targetT.members) && targetT.members.length > 0) {
      const mappedMembers = targetT.members.map((m) => ({
        memberNo: m.memberNo || '',
        name: m.name || '',
        kana: m.kana || '',
        isUnder18: templateIsKids ? true : Boolean(m.isUnder18),
        birthDate: m.birthDate || '',
        guardianName: m.guardianName || ''
      }));

      if (mappedMembers.length > nextLimits.maxMembers) {
        const overCount = mappedMembers.length - nextLimits.maxMembers;
        alert(`人数がオーバーしています。${overCount}名、登録を解除してください。`);
      }

      if (mappedMembers.length < nextLimits.minMembers) {
        const padCount = nextLimits.minMembers - mappedMembers.length;
        setMembers([
          ...mappedMembers,
          ...Array.from({ length: padCount }, () => createEmptyMember(templateIsKids))
        ]);
      } else {
        setMembers(mappedMembers);
      }
    } else {
      setMembers(createMembersByCount(nextLimits.minMembers, templateIsKids));
    }
  };

  const handleMemberChange = (index, field, value) => {
    if (isKidsTeam && field === 'isUnder18' && !value) {
      alert('キッズチームは、代表者を除くメンバー全員が18歳以下である必要があります。');
      return;
    }
    const updated = [...members];
    updated[index] = { ...updated[index], [field]: value };
    if (field === 'isUnder18' && !value) {
      updated[index].birthDate = '';
      updated[index].guardianName = '';
    }
    setMembers(updated);
  };

  const handleAddMemberRow = () => {
    if (members.length >= maxMembers) return;
    setMembers((prev) => [...prev, createEmptyMember(isKidsTeam)]);
  };

  const handleRemoveMemberRow = (index) => {
    if (members.length <= Math.max(1, minMembers)) return;
    setMembers((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleOpenEditTeamModal = (team) => {
    const details = Array.isArray(team.customSongDetails) ? team.customSongDetails : [];
    const findDetail = (priority) => details.find((d) => Number(d.priority) === priority) || null;
    const d1 = findDetail(1);
    const d2 = findDetail(2);
    const d3 = findDetail(3);
    const teamIsKids = Boolean(team.isKidsTeam);
    const teamLimits = getEventMemberLimits(eventData, teamIsKids);

    setEditingTeam({
      ...team,
      isKidsTeam: teamIsKids,
      teamName: team.teamName || team.name || '',
      kana: team.kana || '',
      profileText: String(team.profileText || '').slice(0, 150),
      photographer: team.photographer || '',
      remarks: team.remarks || '',
      members:
        Array.isArray(team.members) && team.members.length > 0
          ? team.members.map((m) => ({
              memberNo: m.memberNo || '',
              name: m.name || '',
              kana: m.kana || '',
              isUnder18: teamIsKids ? true : Boolean(m.isUnder18),
              birthDate: m.birthDate || '',
              guardianName: m.guardianName || ''
            }))
          : createMembersByCount(teamLimits.minMembers, teamIsKids)
    });

    setEditSong1({
      cdType: d1?.cdType || team.requestedSong1CdType || '',
      discNo: d1?.discNo || team.requestedSong1DiscNo || '',
      title: d1?.title || team.requestedSong1 || '',
      genre: d1?.genre || team.requestedSong1Genre || ''
    });
    setEditSong2({
      cdType: d2?.cdType || team.requestedSong2CdType || '',
      discNo: d2?.discNo || team.requestedSong2DiscNo || '',
      title: d2?.title || team.requestedSong2 || '',
      genre: d2?.genre || team.requestedSong2Genre || ''
    });
    setEditSong3({
      cdType: d3?.cdType || team.requestedSong3CdType || '',
      discNo: d3?.discNo || team.requestedSong3DiscNo || '',
      title: d3?.title || team.requestedSong3 || '',
      genre: d3?.genre || team.requestedSong3Genre || ''
    });
  };

  const handleToggleEditKidsTeam = (checked) => {
    setEditingTeam((prev) => {
      if (!prev) return prev;
      const nextLimits = getEventMemberLimits(eventData, checked);
      let nextMembers = checked
        ? prev.members.map((m) => ({ ...m, isUnder18: true }))
        : [...prev.members];
      if (nextMembers.length < nextLimits.minMembers) {
        const padCount = nextLimits.minMembers - nextMembers.length;
        nextMembers = [
          ...nextMembers,
          ...Array.from({ length: padCount }, () => createEmptyMember(checked))
        ];
      }
      return { ...prev, isKidsTeam: checked, members: nextMembers };
    });
  };

  const handleEditTeamMemberChange = (index, field, value) => {
    if (editingTeam?.isKidsTeam && field === 'isUnder18' && !value) {
      alert('キッズチームは、代表者を除くメンバー全員が18歳以下である必要があります。');
      return;
    }
    setEditingTeam((prev) => {
      if (!prev) return prev;
      const updated = [...prev.members];
      updated[index] = { ...updated[index], [field]: value };
      if (field === 'isUnder18' && !value) {
        updated[index].birthDate = '';
        updated[index].guardianName = '';
      }
      return { ...prev, members: updated };
    });
  };

  const handleAddEditTeamMember = () => {
    if (!editingTeam) return;
    if (editingTeam.members.length >= editLimits.maxMembers) return;
    setEditingTeam({
      ...editingTeam,
      members: [...editingTeam.members, createEmptyMember(Boolean(editingTeam.isKidsTeam))]
    });
  };

  const handleRemoveEditTeamMember = (index) => {
    if (!editingTeam) return;
    if (editingTeam.members.length <= Math.max(1, editLimits.minMembers)) return;
    setEditingTeam({
      ...editingTeam,
      members: editingTeam.members.filter((_, idx) => idx !== index)
    });
  };

  const handleSaveEditedTeam = async (e) => {
    e.preventDefault();
    if (!editingTeam) return;
    const trimmedTeamName = (editingTeam.teamName || '').trim();
    if (!trimmedTeamName) return alert('チーム名を入力してください。');
    if ((editingTeam.profileText || '').length > 150) {
      return alert('チーム紹介・PR文は150文字以内で入力してください。');
    }

    const validMembers = editingTeam.members.filter((m) => (m.name || '').trim());
    if (validMembers.length < editLimits.minMembers) {
      return alert(
        `代表者を除くメンバーは最低${editLimits.minMembers}名以上の入力が必要です（現在 ${validMembers.length}名）。`
      );
    }
    if (validMembers.length > editLimits.maxMembers) {
      const overCount = validMembers.length - editLimits.maxMembers;
      return alert(`人数がオーバーしています。${overCount}名、登録を解除してください。`);
    }

    if (editingTeam.isKidsTeam && validMembers.some((m) => !m.isUnder18)) {
      return alert('キッズチームの場合、代表者を除くメンバー全員が18歳以下である必要があります。');
    }

    for (let i = 0; i < validMembers.length; i++) {
      const m = validMembers[i];
      if (m.isUnder18) {
        if (!m.birthDate) {
          return alert(
            `メンバー ${i + 2}（${m.name}）は18歳以下にチェックが入っているため、生年月日を入力してください。`
          );
        }
        const ageOnEvent = calcAgeOnDate(m.birthDate, eventDateStr);
        if (ageOnEvent === null) {
          return alert(`メンバー ${i + 2}（${m.name}）の生年月日を正しく入力してください。`);
        }
        if (ageOnEvent > 18) {
          return alert(
            `メンバー ${i + 2}（${m.name}）はイベント当日（${eventDateStr || '開催日'}）時点で満${ageOnEvent}歳となるため、18歳以下の対象外です。`
          );
        }
        if (!(m.guardianName || '').trim()) {
          return alert(
            `メンバー ${i + 2}（${m.name}）について、JWI HPでチームメンバー登録をした、またはこれからする保護者のお名前をご入力ください。`
          );
        }
      }
    }

    const songEntries = [
      { priority: 1, ...editSong1 },
      { priority: 2, ...editSong2 },
      { priority: 3, ...editSong3 }
    ];

    for (const s of songEntries) {
      if (!s.cdType.trim() || !s.discNo.trim() || !s.title.trim() || !s.genre.trim()) {
        return alert(
          `第${s.priority}希望曲の「CD」「CDのNo」「希望楽曲名」「ジャンル」をすべて入力してください。`
        );
      }
    }

    const finalSong1 = editSong1.title.trim();
    const finalSong2 = editSong2.title.trim();
    const finalSong3 = editSong3.title.trim();

    if (new Set([finalSong1, finalSong2, finalSong3]).size < 3) {
      return alert('第1希望曲・第2希望曲・第3希望曲には、3曲とも異なる楽曲を指定してください。');
    }

    try {
      setSavingEditTeam(true);
      const today = new Date().toISOString().split('T')[0];

      const formattedMembers = validMembers.map((m) => {
        const ageOnEvent = m.isUnder18 ? calcAgeOnDate(m.birthDate, eventDateStr) : null;
        return {
          memberNo: (m.memberNo || '').trim(),
          name: m.name.trim(),
          kana: (m.kana || '').trim(),
          isUnder18: Boolean(m.isUnder18),
          birthDate: m.isUnder18 ? m.birthDate : '',
          guardianName: m.isUnder18 ? (m.guardianName || '').trim() : '',
          ageOnEventDate: ageOnEvent
        };
      });

      const hasUnder18 = formattedMembers.some((m) => m.isUnder18);
      const customSongDetails = songEntries.map((s) => ({
        priority: s.priority,
        cdType: s.cdType.trim(),
        discNo: s.discNo.trim(),
        title: s.title.trim(),
        genre: s.genre.trim()
      }));

      const teamDocRef = doc(db, 'events', eventId, 'teams', editingTeam.id);
      await updateDoc(teamDocRef, {
        teamName: trimmedTeamName,
        name: trimmedTeamName,
        kana: (editingTeam.kana || '').trim(),
        isKidsTeam: Boolean(editingTeam.isKidsTeam),
        profileText: (editingTeam.profileText || '').trim().slice(0, 150),
        members: formattedMembers,
        memberCount: formattedMembers.length,
        hasUnder18,
        requestedSong1: finalSong1,
        requestedSong2: finalSong2,
        requestedSong3: finalSong3,
        requestedSong1Genre: editSong1.genre.trim(),
        requestedSong2Genre: editSong2.genre.trim(),
        requestedSong3Genre: editSong3.genre.trim(),
        requestedSong1CdType: editSong1.cdType.trim(),
        requestedSong2CdType: editSong2.cdType.trim(),
        requestedSong3CdType: editSong3.cdType.trim(),
        requestedSong1DiscNo: editSong1.discNo.trim(),
        requestedSong2DiscNo: editSong2.discNo.trim(),
        requestedSong3DiscNo: editSong3.discNo.trim(),
        customSongDetails,
        selectedSong: finalSong1,
        photographer: (editingTeam.photographer || '').trim(),
        remarks: (editingTeam.remarks || '').trim(),
        updatedAt: today
      });

      setEditingTeam(null);
      fetchEventAndTeams();
      alert('チーム情報を更新しました！');
    } catch (error) {
      console.error('エントリーチーム更新エラー:', error);
      alert('更新に失敗しました。');
    } finally {
      setSavingEditTeam(false);
    }
  };

  const handleOpenEditModal = () => {
    if (eventData) {
      const existingIds =
        Array.isArray(eventData.instructorIds) && eventData.instructorIds.length > 0
          ? eventData.instructorIds
          : Array.isArray(eventData.assignedInstructors)
          ? eventData.assignedInstructors
              .map((inst) => {
                if (inst.id) return inst.id;
                const matched = eligibleInstructors.find((i) => inst.lid && i.lid === inst.lid);
                return matched ? matched.id : null;
              })
              .filter(Boolean)
          : [];

      setEditFormData({
        name: eventData.name || '',
        prefecture: eventData.prefecture || '東京都',
        location: eventData.location || '',
        isPublic: eventData.isPublic ?? true,
        eventDate: eventData.eventDate || '',
        startTime: eventData.startTime || '',
        endTime: eventData.endTime || '',
        registerStart: eventData.registerStart || '',
        registerEnd: eventData.registerEnd || '',
        minMembers: eventData.minMembers ?? 1,
        maxMembers: eventData.maxMembers ?? 9,
        instructorIds: existingIds
      });
      setIsEditModalOpen(true);
    }
  };

  const handleEditChange = (e) => {
    const { name, value, type, checked } = e.target;
    setEditFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleToggleEditInstructor = (instructorId) => {
    setEditFormData((prev) => {
      const exists = prev.instructorIds.includes(instructorId);
      return {
        ...prev,
        instructorIds: exists
          ? prev.instructorIds.filter((id) => id !== instructorId)
          : [...prev.instructorIds, instructorId]
      };
    });
  };

  const handleUpdateEvent = async (e) => {
    e.preventDefault();
    if (!editFormData.name) return alert('カリエンテ名を入力してください');

    try {
      const selectedInstructors = eligibleInstructors
        .filter((inst) => editFormData.instructorIds.includes(inst.id))
        .map((inst) => ({
          id: inst.id,
          lid: inst.lid || '',
          name: inst.name || '',
          role: inst.role || '',
          email: inst.email || ''
        }));

      const eventDocRef = doc(db, 'events', eventId);
      await updateDoc(eventDocRef, {
        ...editFormData,
        assignedInstructors: selectedInstructors
      });
      setIsEditModalOpen(false);
      fetchEventAndTeams();
      alert('開催内容を更新しました！');
    } catch (error) {
      console.error('更新エラー:', error);
      alert('更新に失敗しました。');
    }
  };

  const handleOpenAddTeamModal = () => {
    setSelectedLid('');
    setInstructorSearchKeyword('');
    setSelectedTemplateId('');
    setTeamName('');
    setTeamKana('');
    setIsKidsTeam(false);
    const baseLimits = getEventMemberLimits(eventData, false);
    setMembers(createMembersByCount(baseLimits.minMembers));
    setProfileText('');
    setSaveAsTemplate(false);
    setSong1(createEmptySongInput());
    setSong2(createEmptySongInput());
    setSong3(createEmptySongInput());
    setPhotographer('');
    setRemarks('');
    setIsAddTeamModalOpen(true);
  };

  const handleAdminAddTeam = async (e) => {
    e.preventDefault();
    if (!selectedLid) return alert('代表者を選択してください。');
    const trimmedTeamName = teamName.trim();
    if (!trimmedTeamName) return alert('チーム名を入力してください。');
    if (profileText.length > 150) {
      return alert('チーム紹介・PR文は150文字以内で入力してください。');
    }

    const validMembers = members.filter((m) => (m.name || '').trim());
    if (validMembers.length < minMembers) {
      return alert(
        `代表者を除くメンバーは最低${minMembers}名以上の入力が必要です（現在 ${validMembers.length}名）。`
      );
    }
    if (validMembers.length > maxMembers) {
      const overCount = validMembers.length - maxMembers;
      return alert(`人数がオーバーしています。${overCount}名、登録を解除してください。`);
    }

    if (isKidsTeam && validMembers.some((m) => !m.isUnder18)) {
      return alert('キッズチームの場合、代表者を除くメンバー全員が18歳以下である必要があります。');
    }

    for (let i = 0; i < validMembers.length; i++) {
      const m = validMembers[i];
      if (m.isUnder18) {
        if (!m.birthDate) {
          return alert(
            `メンバー ${i + 2}（${m.name}）は18歳以下にチェックが入っているため、生年月日を入力してください。`
          );
        }
        const ageOnEvent = calcAgeOnDate(m.birthDate, eventDateStr);
        if (ageOnEvent === null) {
          return alert(`メンバー ${i + 2}（${m.name}）の生年月日を正しく入力してください。`);
        }
        if (ageOnEvent > 18) {
          return alert(
            `メンバー ${i + 2}（${m.name}）はイベント当日（${eventDateStr || '開催日'}）時点で満${ageOnEvent}歳となるため、18歳以下の対象外です。`
          );
        }
        if (!(m.guardianName || '').trim()) {
          return alert(
            `メンバー ${i + 2}（${m.name}）について、JWI HPでチームメンバー登録をした、またはこれからする保護者のお名前をご入力ください。`
          );
        }
      }
    }

    const songEntries = [
      { priority: 1, ...song1 },
      { priority: 2, ...song2 },
      { priority: 3, ...song3 }
    ];

    for (const s of songEntries) {
      if (!s.cdType.trim() || !s.discNo.trim() || !s.title.trim() || !s.genre.trim()) {
        return alert(
          `第${s.priority}希望曲の「CD」「CDのNo」「希望楽曲名」「ジャンル」をすべて入力してください。`
        );
      }
    }

    const finalSong1 = song1.title.trim();
    const finalSong2 = song2.title.trim();
    const finalSong3 = song3.title.trim();

    if (new Set([finalSong1, finalSong2, finalSong3]).size < 3) {
      return alert('第1希望曲・第2希望曲・第3希望曲には、3曲とも異なる楽曲を指定してください。');
    }

    try {
      setSubmittingTeam(true);

      const targetNormName = normalizeTeamName(trimmedTeamName);
      const isDuplicateTeam = teams.some((t) => {
        const existingName = t.teamName || t.name || '';
        return normalizeTeamName(existingName) === targetNormName;
      });

      if (isDuplicateTeam) {
        return alert(
          `「${trimmedTeamName}」はこのイベントにすでにエントリー済みです。同じチームでの重複エントリーはできません。`
        );
      }

      const today = new Date().toISOString().split('T')[0];
      const leaderObj = instructors.find((i) => (i.lid || i.id) === selectedLid);

      const formattedMembers = validMembers.map((m) => {
        const ageOnEvent = m.isUnder18 ? calcAgeOnDate(m.birthDate, eventDateStr) : null;
        return {
          memberNo: (m.memberNo || '').trim(),
          name: m.name.trim(),
          kana: (m.kana || '').trim(),
          isUnder18: Boolean(m.isUnder18),
          birthDate: m.isUnder18 ? m.birthDate : '',
          guardianName: m.isUnder18 ? (m.guardianName || '').trim() : '',
          ageOnEventDate: ageOnEvent
        };
      });

      const hasUnder18 = formattedMembers.some((m) => m.isUnder18);

      const customSongDetails = songEntries.map((s) => ({
        priority: s.priority,
        cdType: s.cdType.trim(),
        discNo: s.discNo.trim(),
        title: s.title.trim(),
        genre: s.genre.trim()
      }));

      const teamPayload = {
        eventId,
        leaderLid: selectedLid,
        leaderName: leaderObj?.name || '',
        leaderKana: leaderObj?.kana || '',
        leaderMemberNo: leaderObj?.memberNo || leaderObj?.zinNo || '',
        leaderEmail: leaderObj?.email || '',
        isKidsTeam: Boolean(isKidsTeam),
        teamName: trimmedTeamName,
        name: trimmedTeamName,
        kana: teamKana.trim(),
        profileText: profileText.trim().slice(0, 150),
        members: formattedMembers,
        memberCount: formattedMembers.length,
        hasUnder18,
        requestedSong1: finalSong1,
        requestedSong2: finalSong2,
        requestedSong3: finalSong3,
        requestedSong1Genre: song1.genre.trim(),
        requestedSong2Genre: song2.genre.trim(),
        requestedSong3Genre: song3.genre.trim(),
        requestedSong1CdType: song1.cdType.trim(),
        requestedSong2CdType: song2.cdType.trim(),
        requestedSong3CdType: song3.cdType.trim(),
        requestedSong1DiscNo: song1.discNo.trim(),
        requestedSong2DiscNo: song2.discNo.trim(),
        requestedSong3DiscNo: song3.discNo.trim(),
        customSongDetails,
        selectedSong: finalSong1,
        photographer: photographer.trim(),
        remarks: remarks.trim(),
        venue: '',
        section: '',
        order: '',
        createdAt: today,
        updatedAt: today,
        timestamp: serverTimestamp()
      };

      const addedDocRef = await addDoc(collection(db, 'events', eventId, 'teams'), teamPayload);
      setSelectedTeamIds((prev) => [...prev, addedDocRef.id]);

      await updateDoc(doc(db, 'events', eventId), {
        teamCount: increment(1)
      });

      if (saveAsTemplate) {
        await addDoc(collection(db, 'instructors', selectedLid, 'teams'), {
          teamName: trimmedTeamName,
          kana: teamKana.trim(),
          leaderLid: selectedLid,
          isKidsTeam: Boolean(isKidsTeam),
          members: formattedMembers,
          memberCount: formattedMembers.length,
          profileText: profileText.trim().slice(0, 150),
          createdAt: today,
          updatedAt: today
        });
      }

      alert('チームをイベントにエントリーしました！');
      setIsAddTeamModalOpen(false);
      fetchEventAndTeams();
    } catch (error) {
      console.error('チーム追加エラー:', error);
      alert('チームの追加に失敗しました。');
    } finally {
      setSubmittingTeam(false);
    }
  };

  const handleDeleteTeam = async (e, teamId, teamNameStr) => {
    e.stopPropagation();
    if (!window.confirm(`チーム「${teamNameStr}」のエントリーを削除してもよろしいですか？`)) return;

    try {
      await deleteDoc(doc(db, 'events', eventId, 'teams', teamId));
      setSelectedTeamIds((prev) => prev.filter((id) => id !== teamId));
      await updateDoc(doc(db, 'events', eventId), {
        teamCount: increment(-1)
      });
      if (editingTeam?.id === teamId) {
        setEditingTeam(null);
      }
      alert('エントリーを削除しました。');
      fetchEventAndTeams();
    } catch (error) {
      console.error('チーム削除エラー:', error);
      alert('削除に失敗しました。');
    }
  };

  const filteredInstructors = instructors.filter((inst) => {
    const lid = (inst.lid || inst.id).toLowerCase();
    const name = (inst.name || '').toLowerCase();
    const kana = (inst.kana || '').toLowerCase();
    const kw = instructorSearchKeyword.toLowerCase();
    return lid.includes(kw) || name.includes(kw) || kana.includes(kw);
  });

  if (loading) {
    return <div style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>データを読み込んでいます...</div>;
  }

  if (!eventData) {
    return <div style={{ padding: '30px', textAlign: 'center', color: '#ef4444' }}>イベント情報が存在しません。</div>;
  }

  const canAddMoreMembers = members.length < maxMembers;
  const canAddMoreEditMembers = editingTeam ? editingTeam.members.length < editLimits.maxMembers : false;

  return (
    <div style={styles.container} data-songs-count={songs.length}>
      <button onClick={() => navigate('/events')} style={styles.backBtn}>
        ← イベント一覧に戻る
      </button>

      <div style={styles.headerRow}>
        <div style={styles.titleBlock}>
          <h1 style={styles.eventTitle}>{eventData.name || '無題のイベント'}</h1>
          <div style={styles.locationText}>
            @{eventData.prefecture || ''} {eventData.location || '会場未設定'}
          </div>
          {resolvedInstructors.length > 0 && (
            <div style={styles.instructorSubText}>
              担当講師: {resolvedInstructors.map((i) => `${i.name}${i.role ? ` (${i.role})` : ''}`).join('、 ')}
            </div>
          )}
        </div>

        <div style={styles.metaBlock}>
          <span style={styles.metaLabel}>開催日:</span>
          <span style={styles.metaValue}>{eventData.eventDate || '未定'}</span>
        </div>

        <div style={styles.metaBlock}>
          <span style={styles.metaLabel}>時間:</span>
          <span style={styles.metaValue}>
            {eventData.startTime || '00:00'} ～ {eventData.endTime || '00:00'}
          </span>
        </div>

        <button onClick={handleOpenEditModal} style={styles.editBtn}>
          開催内容を変更
        </button>
      </div>

      <div style={styles.approvalBanner}>
        <div style={styles.approvalStatusGroup}>
          <span
            style={
              isOrderApproved ? styles.statusApprovedPill : styles.statusDraftPill
            }
          >
            {isOrderApproved
              ? '✓ 代表者連絡準備完了（ZES/JAMMER編集ロック中）'
              : '調整中（ZES/JAMMER編集可能）'}
          </span>
          <span style={styles.approvalHintText}>
            {isOrderApproved
              ? '担当講師の編集はロックされています。代表者へ発表順を通知できます。'
              : 'ZES / JAMMERの調整が完了したら承認して編集をロックしてください。'}
          </span>
        </div>

        <div style={styles.approvalBtnGroup}>
          {!isOrderApproved ? (
            <button
              type="button"
              onClick={handleApproveOrderReady}
              disabled={confirmingOrder}
              style={styles.approveOrderBtn}
            >
              {confirmingOrder
                ? '承認処理中...'
                : '✓ 発表順を確定する（編集ロック）'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleUnlockOrderForAdjustment}
              disabled={confirmingOrder}
              style={styles.unlockOrderBtn}
            >
              {confirmingOrder ? '処理中...' : '承認を解除して再調整'}
            </button>
          )}
        </div>
      </div>

      <div style={styles.card}>
        <div style={styles.cardHeaderRow}>
          <div style={styles.entryCountHeader}>
            <strong>現在のエントリー数:</strong> {displayedTeams.length} チーム（全 {teams.length} チーム中）
            <span style={styles.selectedCountPill}>
              メール送信対象: {selectedTeamIds.length} / {teams.length} チーム
            </span>
            <span style={{ fontSize: '0.82rem', color: '#64748b', marginLeft: '10px' }}>
              （行クリックで編集 / 左のチェックで送信対象を選択）
            </span>
          </div>

          <div style={styles.headerActionsRight}>
            <div style={styles.searchBoxInline}>
              <input
                type="text"
                value={teamSearchKeyword}
                onChange={(e) => setTeamSearchKeyword(e.target.value)}
                placeholder="チーム名・代表者・撮影者・曲で検索..."
                style={styles.listSearchInput}
              />
              {teamSearchKeyword && (
                <button
                  type="button"
                  onClick={() => setTeamSearchKeyword('')}
                  style={styles.clearSearchBtn}
                >
                  クリア
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleOpenAddTeamModal}
              style={styles.addTeamBtn}
            >
              + チームを追加
            </button>
            <button
              type="button"
              onClick={() => navigate(`/events/${eventId}/order`)}
              style={styles.orderSettingBtn}
            >
              会場・部・発表順を決める
            </button>
            <button
              type="button"
              onClick={handleOpenSummaryPage}
              disabled={!isOrderDecided}
              title={
                isOrderDecided
                  ? '代表者・メンバー共有用の発表順まとめページを開きます'
                  : '「代表者に発表順を連絡する準備ができた」の承認後に開けます'
              }
              style={{
                ...styles.summaryPageBtn,
                ...(isOrderDecided ? {} : styles.notifyOrderBtnDisabled)
              }}
            >
              発表順まとめ表
            </button>
            <button
              type="button"
              onClick={handleCopySummaryUrl}
              disabled={!isOrderDecided}
              title={
                isOrderDecided
                  ? '発表順まとめページのURLをコピーします'
                  : '「代表者に発表順を連絡する準備ができた」の承認後にコピーできます'
              }
              style={{
                ...styles.copyUrlBtn,
                ...(isOrderDecided ? {} : styles.notifyOrderBtnDisabled)
              }}
            >
              共有URLコピー
            </button>
            <button
              type="button"
              onClick={() => handleNotifyPerformanceOrder('performanceOrder')}
              disabled={!isOrderDecided || notifyingOrder || selectedTeamIds.length === 0}
              title={
                !isOrderDecided
                  ? '「代表者に発表順を連絡する準備ができた」の承認後に有効になります'
                  : selectedTeamIds.length === 0
                  ? '送信するチームにチェックを入れてください'
                  : `チェックした${selectedTeamIds.length}チームの代表者へメール送信します`
              }
              style={{
                ...styles.notifyOrderBtn,
                ...(isOrderDecided && !notifyingOrder && selectedTeamIds.length > 0
                  ? {}
                  : styles.notifyOrderBtnDisabled)
              }}
            >
              {notifyingOrder
                ? '送信中...'
                : `発表順を通知（${selectedTeamIds.length}件）`}
            </button>
          </div>
        </div>

        <div style={styles.tableWrapper}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={{ ...styles.th, width: '4%', textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={allTargetChecked}
                    onChange={handleToggleSelectAllTeams}
                    title="全チーム一括チェック"
                    style={styles.checkboxInput}
                  />
                </th>
                <th style={{ ...styles.th, width: '16%' }}>チーム名</th>
                <th style={{ ...styles.th, width: '12%' }}>代表者名</th>
                <th style={{ ...styles.th, width: '6%' }}>人数</th>
                <th style={{ ...styles.th, width: '15%' }}>希望曲 (1/2/3)</th>
                <th style={{ ...styles.th, width: '11%' }}>撮影者</th>
                <th style={{ ...styles.th, width: '12%' }}>要望・備考</th>
                <th style={{ ...styles.th, width: '7%' }}>会場 / 部</th>
                <th style={{ ...styles.th, width: '6%' }}>発表順</th>
                <th style={{ ...styles.th, width: '6%' }}>登録日</th>
                <th style={{ ...styles.th, width: '6%' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {displayedTeams.length === 0 ? (
                <tr>
                  <td colSpan="11" style={styles.emptyTd}>
                    {teams.length === 0
                      ? '現在登録されているエントリーチームはありません。'
                      : '検索条件に一致するエントリーチームはありません。'}
                  </td>
                </tr>
              ) : (
                displayedTeams.map((team) => {
                  const displayTeamName = team.teamName || team.name || '-';
                  const isChecked = selectedTeamIds.includes(team.id);
                  const memberOnlyCount = Number.isFinite(Number(team.memberCount))
                    ? Number(team.memberCount)
                    : Array.isArray(team.members)
                    ? team.members.length
                    : 0;
                  const displayPeopleCount = team.isKidsTeam ? memberOnlyCount : memberOnlyCount + 1;
                  const matchedMembers =
                    normalizedTeamSearchKw
                      ? (team.members || []).filter(
                          (m) =>
                            (m.name || '').toLowerCase().includes(normalizedTeamSearchKw) ||
                            (m.kana || '').toLowerCase().includes(normalizedTeamSearchKw) ||
                            (m.memberNo || '').toLowerCase().includes(normalizedTeamSearchKw) ||
                            (m.guardianName || '').toLowerCase().includes(normalizedTeamSearchKw)
                        )
                      : [];

                  return (
                    <tr
                      key={team.id}
                      onClick={() => handleOpenEditTeamModal(team)}
                      style={{
                        ...styles.clickableRow,
                        ...(isChecked ? {} : styles.uncheckedRow)
                      }}
                    >
                      <td
                        style={{ ...styles.tdCenter, width: '4%' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleTeamCheck(team.id)}
                          aria-label={`${displayTeamName} をメール送信対象にする`}
                          style={styles.checkboxInput}
                        />
                      </td>
                      <td style={{ ...styles.td, fontWeight: 'bold' }}>
                        <div>
                          {displayTeamName}
                          {team.isKidsTeam && (
                            <span style={styles.kidsBadge} title="キッズチーム（代表者は人数外・全員18歳以下）">
                              キッズ
                            </span>
                          )}
                          {team.hasUnder18 && (
                            <span style={styles.under18Badge} title="18歳以下のメンバーが在籍しています">
                              ⚠️ 18歳以下有
                            </span>
                          )}
                        </div>
                        {matchedMembers.length > 0 && (
                          <div style={styles.memberHitBadge}>
                            メンバー該当: {matchedMembers.map((m) => m.name).join('、')}
                          </div>
                        )}
                      </td>
                      <td style={styles.td}>{team.leaderName || '-'}</td>
                      <td style={styles.tdCenter}>
                        {displayPeopleCount}
                        {team.isKidsTeam && (
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>※代表者外</div>
                        )}
                      </td>
                      <td style={styles.td}>
                        1: {team.requestedSong1 || '-'}<br />
                        <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                          2: {team.requestedSong2 || '-'} / 3: {team.requestedSong3 || '-'}
                        </span>
                      </td>
                      <td style={styles.td}>{team.photographer || '-'}</td>
                      <td style={styles.td}>
                        {team.remarks || '-'}
                        {Array.isArray(team.customSongDetails) && team.customSongDetails.length > 0 && (
                          <div style={{ fontSize: '0.75rem', color: '#2563eb', marginTop: '4px' }}>
                            [希望曲詳細] {team.customSongDetails.map((c) =>
                              `第${c.priority}:${c.title}(${[c.cdType, c.discNo ? `No.${c.discNo}` : '', c.genre].filter(Boolean).join('/') || '-'})`
                            ).join('、')}
                          </div>
                        )}
                      </td>
                      <td style={styles.tdCenter}>
                        {team.venue || '-'} / {team.section || '-'}
                      </td>
                      <td style={styles.tdCenter}>{team.order || '-'}</td>
                      <td style={styles.td}>{team.createdAt || '-'}</td>
                      <td style={styles.tdCenter}>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteTeam(e, team.id, displayTeamName)}
                          style={styles.deleteTeamBtn}
                        >
                          削除
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* --- 管理者によるエントリーチーム編集モーダル --- */}
      {editingTeam && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContentLarge}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#0f172a' }}>
                  エントリーチーム編集（{editingTeam.teamName || editingTeam.name}）
                </h2>
                <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '2px' }}>
                  代表者: {editingTeam.leaderName || '-'} {editingTeam.leaderLid ? `[${editingTeam.leaderLid}]` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => handleDeleteTeam(e, editingTeam.id, editingTeam.teamName || editingTeam.name || 'チーム')}
                style={styles.deleteTeamBtn}
              >
                エントリー削除
              </button>
            </div>

            <form onSubmit={handleSaveEditedTeam} style={styles.form}>
              <div style={styles.rowInputs}>
                <label style={{ ...styles.label, flex: 1 }}>
                  チーム名 <span style={styles.required}>*</span>
                  <input
                    type="text"
                    value={editingTeam.teamName}
                    onChange={(e) => setEditingTeam({ ...editingTeam, teamName: e.target.value })}
                    placeholder="例: Fiesta Caliente Team"
                    required
                    style={styles.input}
                  />
                </label>
                <label style={{ ...styles.label, flex: 1 }}>
                  チーム名フリガナ
                  <input
                    type="text"
                    value={editingTeam.kana}
                    onChange={(e) => setEditingTeam({ ...editingTeam, kana: e.target.value })}
                    placeholder="例: フィエスタ カリエンテ チーム"
                    style={styles.input}
                  />
                </label>
              </div>

              <div style={styles.kidsTeamBox}>
                <label style={{ fontSize: '0.86rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: '#1e3a8a' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(editingTeam.isKidsTeam)}
                    onChange={(e) => handleToggleEditKidsTeam(e.target.checked)}
                  />
                  <span>キッズチーム（代表者を除き、メンバー全員が18歳以下のチーム）</span>
                </label>
              </div>

              <label style={styles.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>チーム紹介・PR文（最大150文字）</span>
                  <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 'normal' }}>
                    {(editingTeam.profileText || '').length} / 150文字
                  </span>
                </div>
                <textarea
                  value={editingTeam.profileText}
                  onChange={(e) =>
                    setEditingTeam({
                      ...editingTeam,
                      profileText: e.target.value.slice(0, 150)
                    })
                  }
                  maxLength={150}
                  rows={3}
                  placeholder="MC紹介用のコメントなどがあれば入力してください"
                  style={styles.textarea}
                />
              </label>

              <div style={styles.memberSectionHeader}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', color: '#1e293b' }}>
                    {editingTeam.isKidsTeam
                      ? `メンバー情報（計 ${editingTeam.members.length}名：キッズメンバー ${editingTeam.members.length}名 ※代表者は人数外）`
                      : `メンバー情報（計 ${editingTeam.members.length + 1}名：代表者 + メンバー ${editingTeam.members.length}名）`}
                  </h3>
                  <div style={styles.memberNoteText}>
                    ※代表者を除く、{editLimits.minMembers}名 ～ {editLimits.maxMembers}名 のメンバーを入力してください。
                    {editingTeam.isKidsTeam && '（全員18歳以下必須）'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleAddEditTeamMember}
                  disabled={!canAddMoreEditMembers}
                  style={{
                    ...styles.addMemberBtnSmall,
                    ...(!canAddMoreEditMembers ? styles.addBtnDisabled : {})
                  }}
                >
                  {canAddMoreEditMembers
                    ? '+ メンバーを追加'
                    : `上限に達しました（最大${editLimits.maxMembers}名）`}
                </button>
              </div>

              {editingTeam.members.length > editLimits.maxMembers && (
                <div style={styles.overWarningBox}>
                  人数がオーバーしています。{editingTeam.members.length - editLimits.maxMembers}名、登録を解除してください。
                </div>
              )}

              <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={styles.leaderMemberCard}>
                  <strong style={{ fontSize: '0.82rem', color: '#9a3412' }}>
                    メンバー 1（代表者）{editingTeam.isKidsTeam ? ' ※人数・請求対象外' : ''}
                  </strong>
                  <div style={{ fontSize: '0.88rem', color: '#1e293b', marginTop: '2px' }}>
                    {editingTeam.leaderMemberNo ? `ZIN No: ${editingTeam.leaderMemberNo} / ` : ''}
                    <strong>{editingTeam.leaderName || '（代表者名未設定）'}</strong>
                    {editingTeam.leaderKana ? `（${editingTeam.leaderKana}）` : ''}
                  </div>
                </div>

                {editingTeam.members.map((m, idx) => {
                  const calculatedAge = m.birthDate ? calcAgeOnDate(m.birthDate, eventDateStr) : null;
                  const canRemove = editingTeam.members.length > Math.max(1, editLimits.minMembers);
                  return (
                    <div key={idx} style={styles.memberCardMini}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#475569' }}>
                          メンバー {idx + 2}
                        </span>
                        {canRemove && (
                          <button
                            type="button"
                            onClick={() => handleRemoveEditTeamMember(idx)}
                            style={styles.removeRowBtn}
                          >
                            削除
                          </button>
                        )}
                      </div>
                      <div style={styles.rowInputs}>
                        <input
                          type="text"
                          value={m.memberNo || ''}
                          onChange={(e) => handleEditTeamMemberChange(idx, 'memberNo', e.target.value)}
                          placeholder="ZIN No"
                          style={{ ...styles.input, flex: '0 1 130px' }}
                        />
                        <input
                          type="text"
                          value={m.name}
                          onChange={(e) => handleEditTeamMemberChange(idx, 'name', e.target.value)}
                          placeholder="氏名"
                          style={{ ...styles.input, flex: 2 }}
                        />
                        <input
                          type="text"
                          value={m.kana}
                          onChange={(e) => handleEditTeamMemberChange(idx, 'kana', e.target.value)}
                          placeholder="フリガナ"
                          style={{ ...styles.input, flex: 2 }}
                        />
                      </div>
                      <div style={{ marginTop: '6px' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(m.isUnder18)}
                            disabled={Boolean(editingTeam.isKidsTeam)}
                            onChange={(e) => handleEditTeamMemberChange(idx, 'isUnder18', e.target.checked)}
                          />
                          <span>
                            18歳以下（イベント当日{eventDateStr ? ` ${eventDateStr} ` : ''}時点で18歳以下）
                            {editingTeam.isKidsTeam && ' ※キッズチーム必須'}
                          </span>
                        </label>
                        {m.isUnder18 && (
                          <div style={styles.minorDetailBox}>
                            <div style={styles.rowInputs}>
                              <label style={{ ...styles.label, flex: '0 1 200px' }}>
                                生年月日 <span style={styles.required}>*</span>
                                <input
                                  type="date"
                                  value={m.birthDate || ''}
                                  onChange={(e) => handleEditTeamMemberChange(idx, 'birthDate', e.target.value)}
                                  required={m.isUnder18}
                                  style={styles.input}
                                />
                                {calculatedAge !== null && (
                                  <span
                                    style={{
                                      fontSize: '0.76rem',
                                      fontWeight: 'bold',
                                      color: calculatedAge > 18 ? '#dc2626' : '#15803d'
                                    }}
                                  >
                                    イベント当日時点: 満{calculatedAge}歳
                                    {calculatedAge > 18 ? '（18歳以下対象外）' : '（18歳以下対象）'}
                                  </span>
                                )}
                              </label>
                              <label style={{ ...styles.label, flex: '1 1 260px' }}>
                                JWI HPでチームメンバー登録をした、またはこれからする保護者のお名前をご入力ください。 <span style={styles.required}>*</span>
                                <input
                                  type="text"
                                  value={m.guardianName || ''}
                                  onChange={(e) => handleEditTeamMemberChange(idx, 'guardianName', e.target.value)}
                                  placeholder="保護者のお名前を入力してください"
                                  required={m.isUnder18}
                                  style={styles.input}
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <hr style={{ border: '0', borderTop: '1px solid #e2e8f0', margin: '6px 0' }} />

              <h3 style={{ fontSize: '1rem', margin: '0 0 2px 0', color: '#1e293b' }}>
                希望曲（第1〜第3希望・3曲すべて必須・重複不可）
              </h3>
              <p style={styles.hintText}>
                第1〜第3希望まで、CD（ZIN / MM / その他）・CDのNo・希望楽曲名・ジャンルの4項目すべてをご入力ください。3曲とも異なる楽曲をご指定ください。
              </p>

              <SongInputBlock label="第1希望曲" value={editSong1} onChange={setEditSong1} />
              <SongInputBlock label="第2希望曲" value={editSong2} onChange={setEditSong2} />
              <SongInputBlock label="第3希望曲" value={editSong3} onChange={setEditSong3} />

              <label style={styles.label}>
                撮影者（任意）
                <input
                  type="text"
                  value={editingTeam.photographer || ''}
                  onChange={(e) => setEditingTeam({ ...editingTeam, photographer: e.target.value })}
                  placeholder="例: 山田 太郎"
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                備考・連絡事項
                <textarea
                  value={editingTeam.remarks}
                  onChange={(e) => setEditingTeam({ ...editingTeam, remarks: e.target.value })}
                  rows={2}
                  placeholder="運営への連絡事項があれば入力してください"
                  style={styles.textarea}
                />
              </label>

              <div style={styles.modalActions}>
                <button type="button" onClick={() => setEditingTeam(null)} style={styles.cancelBtn}>
                  キャンセル
                </button>
                <button type="submit" disabled={savingEditTeam} style={styles.submitBtn}>
                  {savingEditTeam ? '保存中...' : '変更を保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- 管理者による代理チームエントリー追加モーダル --- */}
      {isAddTeamModalOpen && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContentLarge}>
            <h2 style={{ marginTop: 0, marginBottom: '15px' }}>管理者によるチームエントリー追加</h2>
            <form onSubmit={handleAdminAddTeam} style={styles.form}>
              <div style={styles.searchSelectBox}>
                <label style={styles.label}>
                  代表者検索（LID・名前・フリガナ）
                  <input
                    type="text"
                    value={instructorSearchKeyword}
                    onChange={(e) => setInstructorSearchKeyword(e.target.value)}
                    placeholder="例: L001 または 山田"
                    style={styles.input}
                  />
                </label>

                <label style={styles.label}>
                  代表者を選択 <span style={styles.required}>*</span>
                  <select
                    value={selectedLid}
                    onChange={(e) => setSelectedLid(e.target.value)}
                    required
                    style={styles.input}
                  >
                    <option value="">-- 代表者を選択してください --</option>
                    {filteredInstructors.map((inst) => {
                      const lid = inst.lid || inst.id;
                      return (
                        <option key={lid} value={lid}>
                          [{lid}] {inst.name}（{inst.kana || 'ふりがななし'}）
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>

              {selectedLid && (
                <div style={styles.searchSelectBox}>
                  <span style={styles.label}>登録済みチームフォーマット</span>
                  <div style={styles.templateRow}>
                    <select
                      value={selectedTemplateId}
                      onChange={handleSelectTemplate}
                      style={{ ...styles.input, flex: 1 }}
                    >
                      <option value="">-- 手入力（選択解除で入力内容をリセット） --</option>
                      {instructorTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.isKidsTeam ? '[キッズ] ' : ''}{t.teamName || t.name}（メンバー {t.members?.length || 0}名）
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={clearTeamAndMembers}
                      style={styles.resetBtn}
                    >
                      入力内容をリセット
                    </button>
                  </div>
                </div>
              )}

              <div style={styles.rowInputs}>
                <label style={{ ...styles.label, flex: 1 }}>
                  チーム名 <span style={styles.required}>*</span>
                  <input
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="例: Fiesta Caliente Team"
                    required
                    style={styles.input}
                  />
                </label>
                <label style={{ ...styles.label, flex: 1 }}>
                  チーム名フリガナ
                  <input
                    type="text"
                    value={teamKana}
                    onChange={(e) => setTeamKana(e.target.value)}
                    placeholder="例: フィエスタ カリエンテ チーム"
                    style={styles.input}
                  />
                </label>
              </div>

              <div style={styles.kidsTeamBox}>
                <label style={{ fontSize: '0.86rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: '#1e3a8a' }}>
                  <input
                    type="checkbox"
                    checked={isKidsTeam}
                    onChange={(e) => handleToggleAddKidsTeam(e.target.checked)}
                  />
                  <span>キッズチーム（代表者を除き、メンバー全員が18歳以下のチーム）</span>
                </label>
              </div>

              <label style={styles.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>チーム紹介・PR文（最大150文字）</span>
                  <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 'normal' }}>
                    {profileText.length} / 150文字
                  </span>
                </div>
                <textarea
                  value={profileText}
                  onChange={(e) => setProfileText(e.target.value.slice(0, 150))}
                  maxLength={150}
                  rows={3}
                  placeholder="MC紹介用のコメントなどがあれば入力してください"
                  style={styles.textarea}
                />
              </label>

              {!selectedTemplateId && selectedLid && (
                <label style={{ ...styles.label, flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    checked={saveAsTemplate}
                    onChange={(e) => setSaveAsTemplate(e.target.checked)}
                  />
                  この内容を新たなチームテンプレートとしても保存する
                </label>
              )}

              <div style={styles.memberSectionHeader}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', color: '#1e293b' }}>
                    {isKidsTeam
                      ? `メンバー情報（計 ${members.length}名：キッズメンバー ${members.length}名 ※代表者は人数外）`
                      : `メンバー情報（計 ${members.length + 1}名：代表者 + メンバー ${members.length}名）`}
                  </h3>
                  <div style={styles.memberNoteText}>
                    ※代表者を除く、{minMembers}名 ～ {maxMembers}名 のメンバーを入力してください。
                    {isKidsTeam && '（全員18歳以下必須）'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleAddMemberRow}
                  disabled={!canAddMoreMembers}
                  style={{
                    ...styles.addMemberBtnSmall,
                    ...(!canAddMoreMembers ? styles.addBtnDisabled : {})
                  }}
                >
                  {canAddMoreMembers
                    ? '+ メンバーを追加'
                    : `上限に達しました（最大${maxMembers}名）`}
                </button>
              </div>

              {members.length > maxMembers && (
                <div style={styles.overWarningBox}>
                  人数がオーバーしています。{members.length - maxMembers}名、登録を解除してください。
                </div>
              )}

              <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={styles.leaderMemberCard}>
                  <strong style={{ fontSize: '0.82rem', color: '#9a3412' }}>
                    メンバー 1（代表者）{isKidsTeam ? ' ※人数・請求対象外' : ''}
                  </strong>
                  <div style={{ fontSize: '0.88rem', color: '#1e293b', marginTop: '2px' }}>
                    {selectedLeaderObj ? (
                      <>
                        {selectedLeaderObj.memberNo || selectedLeaderObj.zinNo
                          ? `ZIN No: ${selectedLeaderObj.memberNo || selectedLeaderObj.zinNo} / `
                          : ''}
                        <strong>{selectedLeaderObj.name || '（代表者名未設定）'}</strong>
                        {selectedLeaderObj.kana ? `（${selectedLeaderObj.kana}）` : ''}
                      </>
                    ) : (
                      '（上で代表者を選択すると自動表示されます）'
                    )}
                  </div>
                </div>

                {members.map((m, idx) => {
                  const calculatedAge = m.birthDate ? calcAgeOnDate(m.birthDate, eventDateStr) : null;
                  const canRemove = members.length > Math.max(1, minMembers);
                  return (
                    <div key={idx} style={styles.memberCardMini}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#475569' }}>
                          メンバー {idx + 2}
                        </span>
                        {canRemove && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMemberRow(idx)}
                            style={styles.removeRowBtn}
                          >
                            削除
                          </button>
                        )}
                      </div>
                      <div style={styles.rowInputs}>
                        <input
                          type="text"
                          value={m.memberNo || ''}
                          onChange={(e) => handleMemberChange(idx, 'memberNo', e.target.value)}
                          placeholder="ZIN No"
                          style={{ ...styles.input, flex: '0 1 130px' }}
                        />
                        <input
                          type="text"
                          value={m.name}
                          onChange={(e) => handleMemberChange(idx, 'name', e.target.value)}
                          placeholder="氏名"
                          style={{ ...styles.input, flex: 2 }}
                        />
                        <input
                          type="text"
                          value={m.kana}
                          onChange={(e) => handleMemberChange(idx, 'kana', e.target.value)}
                          placeholder="フリガナ"
                          style={{ ...styles.input, flex: 2 }}
                        />
                      </div>
                      <div style={{ marginTop: '6px' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(m.isUnder18)}
                            disabled={isKidsTeam}
                            onChange={(e) => handleMemberChange(idx, 'isUnder18', e.target.checked)}
                          />
                          <span>
                            18歳以下（イベント当日{eventDateStr ? ` ${eventDateStr} ` : ''}時点で18歳以下）
                            {isKidsTeam && ' ※キッズチーム必須'}
                          </span>
                        </label>
                        {m.isUnder18 && (
                          <div style={styles.minorDetailBox}>
                            <div style={styles.rowInputs}>
                              <label style={{ ...styles.label, flex: '0 1 200px' }}>
                                生年月日 <span style={styles.required}>*</span>
                                <input
                                  type="date"
                                  value={m.birthDate || ''}
                                  onChange={(e) => handleMemberChange(idx, 'birthDate', e.target.value)}
                                  required={m.isUnder18}
                                  style={styles.input}
                                />
                                {calculatedAge !== null && (
                                  <span
                                    style={{
                                      fontSize: '0.76rem',
                                      fontWeight: 'bold',
                                      color: calculatedAge > 18 ? '#dc2626' : '#15803d'
                                    }}
                                  >
                                    イベント当日時点: 満{calculatedAge}歳
                                    {calculatedAge > 18 ? '（18歳以下対象外）' : '（18歳以下対象）'}
                                  </span>
                                )}
                              </label>
                              <label style={{ ...styles.label, flex: '1 1 260px' }}>
                                JWI HPでチームメンバー登録をした、またはこれからする保護者のお名前をご入力ください。 <span style={styles.required}>*</span>
                                <input
                                  type="text"
                                  value={m.guardianName || ''}
                                  onChange={(e) => handleMemberChange(idx, 'guardianName', e.target.value)}
                                  placeholder="保護者のお名前を入力してください"
                                  required={m.isUnder18}
                                  style={styles.input}
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <hr style={{ border: '0', borderTop: '1px solid #e2e8f0', margin: '10px 0' }} />

              <h3 style={{ fontSize: '1rem', margin: '0 0 2px 0', color: '#1e293b' }}>
                希望曲（第1〜第3希望・3曲すべて必須・重複不可）
              </h3>
              <p style={styles.hintText}>
                第1〜第3希望まで、CD（ZIN / MM / その他）・CDのNo・希望楽曲名・ジャンルの4項目すべてをご入力ください。3曲とも異なる楽曲をご指定ください。
              </p>

              <SongInputBlock label="第1希望曲" value={song1} onChange={setSong1} />
              <SongInputBlock label="第2希望曲" value={song2} onChange={setSong2} />
              <SongInputBlock label="第3希望曲" value={song3} onChange={setSong3} />

              <label style={styles.label}>
                撮影者（任意）
                <input
                  type="text"
                  value={photographer}
                  onChange={(e) => setPhotographer(e.target.value)}
                  placeholder="例: 山田 太郎"
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                備考・連絡事項
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={2}
                  placeholder="運営への連絡事項があれば入力してください"
                  style={styles.textarea}
                />
              </label>

              <div style={styles.modalActions}>
                <button type="button" onClick={() => setIsAddTeamModalOpen(false)} style={styles.cancelBtn}>キャンセル</button>
                <button type="submit" disabled={submittingTeam} style={styles.submitBtn}>
                  {submittingTeam ? '登録中...' : 'この内容でエントリーする'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- イベント編集モーダル --- */}
      {isEditModalOpen && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent}>
            <h2 style={{ marginTop: 0, marginBottom: '15px' }}>開催内容の変更</h2>
            <form onSubmit={handleUpdateEvent} style={styles.form}>
              <label style={styles.label}>
                カリエンテ名:
                <input type="text" name="name" value={editFormData.name} onChange={handleEditChange} required style={styles.input} />
              </label>

              <div style={styles.rowInputs}>
                <label style={styles.label}>
                  都道府県:
                  <select name="prefecture" value={editFormData.prefecture} onChange={handleEditChange} style={styles.input}>
                    {PREFECTURES.map((pref) => <option key={pref} value={pref}>{pref}</option>)}
                  </select>
                </label>
                <label style={{ ...styles.label, flex: 2 }}>
                  会場:
                  <input type="text" name="location" value={editFormData.location} onChange={handleEditChange} placeholder="例: パシフィコ横浜" style={styles.input} />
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
                      const checked = (editFormData.instructorIds || []).includes(inst.id);
                      return (
                        <label key={inst.id} style={styles.instructorCheckboxLabel}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleEditInstructor(inst.id)}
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
                <input type="checkbox" name="isPublic" checked={editFormData.isPublic} onChange={handleEditChange} />
                表ページに公開する
              </label>

              <div style={styles.rowInputs}>
                <label style={styles.label}>開催日: <input type="date" name="eventDate" value={editFormData.eventDate} onChange={handleEditChange} style={styles.input} /></label>
                <label style={styles.label}>開始: <input type="time" name="startTime" value={editFormData.startTime} onChange={handleEditChange} style={styles.input} /></label>
                <label style={styles.label}>終了: <input type="time" name="endTime" value={editFormData.endTime} onChange={handleEditChange} style={styles.input} /></label>
              </div>

              <div style={styles.rowInputs}>
                <label style={styles.label}>登録開始日: <input type="date" name="registerStart" value={editFormData.registerStart} onChange={handleEditChange} style={styles.input} /></label>
                <label style={styles.label}>登録終了日: <input type="date" name="registerEnd" value={editFormData.registerEnd} onChange={handleEditChange} style={styles.input} /></label>
              </div>

              <div>
                <div style={styles.rowInputs}>
                  <label style={styles.label}>
                    メンバー下限数:
                    <input type="number" name="minMembers" value={editFormData.minMembers} onChange={handleEditChange} min="1" style={styles.input} />
                  </label>
                  <label style={styles.label}>
                    メンバー上限数:
                    <input type="number" name="maxMembers" value={editFormData.maxMembers} onChange={handleEditChange} min="1" style={styles.input} />
                  </label>
                </div>
                <div style={styles.memberNoteText}>※代表者は除く（キッズチームは自動で+1名枠になります）</div>
              </div>

              <div style={styles.modalActions}>
                <button type="button" onClick={() => setIsEditModalOpen(false)} style={styles.cancelBtn}>キャンセル</button>
                <button type="submit" style={styles.submitBtn}>変更を保存</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const styles = {
  container: { padding: '20px 30px', backgroundColor: '#f8fafc', minHeight: '100vh', fontFamily: 'sans-serif' },
  backBtn: { marginBottom: '15px', padding: '6px 14px', cursor: 'pointer', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#ffffff', fontSize: '0.85rem', color: '#475569' },
  headerRow: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '20px', marginBottom: '16px' },
  titleBlock: { display: 'flex', flexDirection: 'column' },
  eventTitle: { fontSize: '1.8rem', fontWeight: 'bold', color: '#0f172a', margin: 0 },
  locationText: { fontSize: '0.95rem', color: '#475569', marginTop: '2px' },
  instructorSubText: { fontSize: '0.85rem', color: '#334155', marginTop: '4px', fontWeight: 'bold' },
  metaBlock: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.95rem' },
  metaLabel: { fontWeight: 'bold', color: '#0f172a' },
  metaValue: { color: '#334155' },
  editBtn: { marginLeft: 'auto', backgroundColor: '#f28b82', color: '#ffffff', border: 'none', padding: '10px 22px', borderRadius: '20px', fontSize: '0.95rem', fontWeight: 'bold', cursor: 'pointer' },
  approvalBanner: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    backgroundColor: '#ffffff',
    border: '1px solid #cbd5e1',
    borderRadius: '12px',
    padding: '14px 20px',
    marginBottom: '18px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
  },
  approvalStatusGroup: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px'
  },
  statusApprovedPill: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    border: '1px solid #86efac',
    padding: '5px 12px',
    borderRadius: '999px',
    fontSize: '0.82rem',
    fontWeight: 'bold'
  },
  statusDraftPill: {
    backgroundColor: '#fef3c7',
    color: '#b45309',
    border: '1px solid #fcd34d',
    padding: '5px 12px',
    borderRadius: '999px',
    fontSize: '0.82rem',
    fontWeight: 'bold'
  },
  approvalHintText: {
    fontSize: '0.84rem',
    color: '#475569'
  },
  approvalBtnGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px'
  },
  approveOrderBtn: {
    backgroundColor: '#0f172a',
    color: '#ffffff',
    border: 'none',
    padding: '10px 18px',
    borderRadius: '8px',
    fontSize: '0.88rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  unlockOrderBtn: {
    backgroundColor: '#fff7ed',
    color: '#c2410c',
    border: '1px solid #fdba74',
    padding: '8px 14px',
    borderRadius: '8px',
    fontSize: '0.84rem',
    fontWeight: 'bold',
    cursor: 'pointer'
  },
  card: { background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' },
  cardHeaderRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' },
  entryCountHeader: { fontSize: '1.05rem', color: '#1e293b', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' },
  selectedCountPill: { display: 'inline-block', backgroundColor: '#dcfce7', color: '#166534', border: '1px solid #86efac', borderRadius: '999px', padding: '2px 10px', fontSize: '0.8rem', fontWeight: 'bold', marginLeft: '6px' },
  headerActionsRight: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
  searchBoxInline: { display: 'flex', alignItems: 'center', gap: '6px' },
  listSearchInput: { padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', minWidth: '240px', backgroundColor: '#fff' },
  clearSearchBtn: { padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#f1f5f9', color: '#475569', fontSize: '0.8rem', cursor: 'pointer' },
  addTeamBtn: { backgroundColor: '#10b981', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 'bold', cursor: 'pointer' },
  orderSettingBtn: { backgroundColor: '#ffb74d', color: '#ffffff', border: 'none', padding: '8px 18px', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 'bold', cursor: 'pointer' },
  summaryPageBtn: { backgroundColor: '#0284c7', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 'bold', cursor: 'pointer' },
  copyUrlBtn: { backgroundColor: '#475569', color: '#ffffff', border: 'none', padding: '8px 14px', borderRadius: '8px', fontSize: '0.88rem', fontWeight: 'bold', cursor: 'pointer' },
  notifyOrderBtn: { backgroundColor: '#16a34a', color: '#ffffff', border: 'none', padding: '8px 18px', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 'bold', cursor: 'pointer' },
  notifyOrderBtnDisabled: { backgroundColor: '#cbd5e1', color: '#64748b', cursor: 'not-allowed' },
  tableWrapper: { width: '100%', overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' },
  th: { backgroundColor: '#f6b179', color: '#1e293b', padding: '12px 14px', fontWeight: 'bold', whiteSpace: 'nowrap' },
  checkboxInput: { width: '16px', height: '16px', cursor: 'pointer' },
  clickableRow: { borderBottom: '1px solid #f1f5f9', cursor: 'pointer', transition: 'background-color 0.15s ease' },
  uncheckedRow: { backgroundColor: '#f8fafc', opacity: 0.78 },
  td: { padding: '14px', color: '#334155' },
  tdCenter: { padding: '14px', color: '#334155', textAlign: 'center', whiteSpace: 'nowrap' },
  emptyTd: { padding: '40px', textAlign: 'center', color: '#94a3b8' },
  deleteTeamBtn: { backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', padding: '4px 10px', borderRadius: '4px', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 'bold' },
  kidsBadge: { display: 'inline-block', backgroundColor: '#dbeafe', color: '#1d4ed8', border: '1px solid #93c5fd', fontSize: '0.72rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', marginLeft: '6px' },
  kidsTeamBox: { backgroundColor: '#eff6ff', border: '1px solid #93c5fd', borderRadius: '8px', padding: '10px 12px' },
  under18Badge: { display: 'inline-block', backgroundColor: '#fef3c7', color: '#b45309', fontSize: '0.75rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', marginLeft: '6px' },
  memberHitBadge: { marginTop: '4px', fontSize: '0.76rem', color: '#1e40af', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', padding: '2px 6px', display: 'inline-block', fontWeight: 'normal' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 },
  modalContent: { background: '#ffffff', padding: '30px', borderRadius: '12px', width: '540px', maxWidth: '94%', maxHeight: '90vh', overflowY: 'auto' },
  modalContentLarge: { background: '#ffffff', padding: '30px', borderRadius: '12px', width: '780px', maxWidth: '94%', maxHeight: '90vh', overflowY: 'auto' },
  form: { display: 'flex', flexDirection: 'column', gap: '12px' },
  label: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.88rem', fontWeight: 'bold', color: '#334155' },
  labelRow: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.88rem', fontWeight: 'bold', color: '#334155' },
  required: { color: '#ef4444' },
  input: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: 'normal', width: '100%', boxSizing: 'border-box' },
  textarea: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontFamily: 'sans-serif', width: '100%', boxSizing: 'border-box' },
  instructorListBox: { border: '1px solid #cbd5e1', borderRadius: '6px', padding: '10px 12px', maxHeight: '150px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', backgroundColor: '#f8fafc', fontWeight: 'normal' },
  instructorCheckboxLabel: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', color: '#1e293b', cursor: 'pointer' },
  memberNoteText: { fontSize: '0.8rem', color: '#64748b', marginTop: '4px', fontWeight: 'normal' },
  hintText: { fontSize: '0.82rem', color: '#64748b', margin: '0 0 6px 0' },
  overWarningBox: { backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: '8px', padding: '10px 12px', fontSize: '0.84rem', fontWeight: 'bold' },
  searchSelectBox: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '10px' },
  templateRow: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
  resetBtn: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#334155', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer', whiteSpace: 'nowrap' },
  rowInputs: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
  memberSectionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginTop: '8px' },
  addMemberBtnSmall: { padding: '6px 12px', backgroundColor: '#fff7ed', color: '#ea580c', border: '1px solid #ea580c', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' },
  addBtnDisabled: { borderColor: '#cbd5e1', backgroundColor: '#f1f5f9', color: '#94a3b8', cursor: 'not-allowed' },
  leaderMemberCard: { backgroundColor: '#fff7ed', border: '1px solid #fdba74', borderRadius: '6px', padding: '10px' },
  memberCardMini: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px' },
  minorDetailBox: { marginTop: '8px', padding: '10px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px' },
  removeRowBtn: { backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: '4px', fontSize: '0.75rem', padding: '2px 8px', cursor: 'pointer' },
  songSelectGroup: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px', borderRadius: '8px' },
  songCardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' },
  searchField: { display: 'flex', flexDirection: 'column', gap: '4px' },
  searchLabel: { fontSize: '0.78rem', fontWeight: 'bold', color: '#475569' },
  modalActions: { display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px' },
  cancelBtn: { padding: '8px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' },
  submitBtn: { padding: '8px 16px', borderRadius: '6px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }
};

export default EventDetailPage;