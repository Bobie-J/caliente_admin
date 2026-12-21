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

const createEmptyMember = () => ({
  name: '',
  kana: '',
  memberNo: '',
  isUnder18: false,
  birthDate: '',
  guardianName: ''
});

const createEmptySongSlot = (initialTitle = '', customDetail = null, allSongs = []) => {
  if (customDetail) {
    return {
      mode: 'custom',
      searchKeyword: '',
      selectedTitle: '',
      customTitle: customDetail.title || initialTitle || '',
      customGenre: customDetail.genre || '',
      customDuration: customDetail.duration || ''
    };
  }

  const trimmed = (initialTitle || '').trim();
  const isRegistered = trimmed && allSongs.some((s) => s.title === trimmed);

  if (trimmed && !isRegistered) {
    return {
      mode: 'custom',
      searchKeyword: '',
      selectedTitle: '',
      customTitle: trimmed,
      customGenre: '',
      customDuration: ''
    };
  }

  return {
    mode: 'select',
    searchKeyword: '',
    selectedTitle: isRegistered ? trimmed : '',
    customTitle: '',
    customGenre: '',
    customDuration: ''
  };
};

const normalizeForMatch = (str = '') => {
  const katakanaToHiragana = str.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
  return katakanaToHiragana
    .toLowerCase()
    .replace(/[\s ・\-_／/()（）【】「」『』.,!！?？&＆'’"“”]/g, '');
};

const getBigrams = (str) => {
  if (str.length < 2) return new Set(str ? [str] : []);
  const set = new Set();
  for (let i = 0; i < str.length - 1; i++) {
    set.add(str.slice(i, i + 2));
  }
  return set;
};

const calcSimilarity = (a, b) => {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (nb.includes(na) || na.includes(nb)) {
    return (Math.min(na.length, nb.length) / Math.max(na.length, nb.length)) * 0.9 + 0.1;
  }

  const setA = getBigrams(na);
  const setB = getBigrams(nb);
  let intersection = 0;
  setA.forEach((bg) => {
    if (setB.has(bg)) intersection += 1;
  });
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
};

const findSimilarSongs = (inputTitle, allSongs, limit = 3) => {
  const trimmed = (inputTitle || '').trim();
  if (trimmed.length < 2) return [];

  return allSongs
    .map((song) => ({
      song,
      score: calcSimilarity(trimmed, song.title || '')
    }))
    .filter((item) => item.score >= 0.28)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.song);
};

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
  const [members, setMembers] = useState([createEmptyMember()]);
  const [profileText, setProfileText] = useState('');
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);

  const [songSlots, setSongSlots] = useState([
    createEmptySongSlot(),
    createEmptySongSlot(),
    createEmptySongSlot()
  ]);
  const [photographer, setPhotographer] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submittingTeam, setSubmittingTeam] = useState(false);

  const [editingTeam, setEditingTeam] = useState(null);
  const [editSongSlots, setEditSongSlots] = useState([
    createEmptySongSlot(),
    createEmptySongSlot(),
    createEmptySongSlot()
  ]);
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

  const handleSelectTemplate = (e) => {
    const tId = e.target.value;
    setSelectedTemplateId(tId);
    if (!tId) {
      setTeamName('');
      setTeamKana('');
      setMembers([createEmptyMember()]);
      setProfileText('');
      return;
    }
    const targetT = instructorTemplates.find((t) => t.id === tId);
    if (targetT) {
      setTeamName(targetT.teamName || targetT.name || '');
      setTeamKana(targetT.kana || '');
      setMembers(
        targetT.members && targetT.members.length > 0
          ? targetT.members.map((m) => ({
              name: m.name || '',
              kana: m.kana || '',
              memberNo: m.memberNo || '',
              isUnder18: Boolean(m.isUnder18),
              birthDate: m.birthDate || '',
              guardianName: m.guardianName || ''
            }))
          : [createEmptyMember()]
      );
      setProfileText(targetT.profileText || '');
    }
  };

  const handleMemberChange = (index, field, value) => {
    const updated = [...members];
    updated[index] = { ...updated[index], [field]: value };
    if (field === 'isUnder18' && !value) {
      updated[index].birthDate = '';
      updated[index].guardianName = '';
    }
    setMembers(updated);
  };

  const handleAddMemberRow = () => {
    if (members.length >= 15) return alert('メンバーは最大15名までです。');
    setMembers([...members, createEmptyMember()]);
  };

  const handleRemoveMemberRow = (index) => {
    if (members.length <= 1) return alert('最低1名のメンバーが必要です。');
    setMembers(members.filter((_, idx) => idx !== index));
  };

  const updateSongSlot = (idx, patch) => {
    setSongSlots((prev) =>
      prev.map((slot, i) => (i === idx ? { ...slot, ...patch } : slot))
    );
  };

  const handleSwitchToCustom = (idx) => {
    const currentSlot = songSlots[idx];
    const initialTitle = currentSlot.customTitle || currentSlot.searchKeyword || '';
    updateSongSlot(idx, {
      mode: 'custom',
      selectedTitle: '',
      customTitle: initialTitle
    });
  };

  const handleSwitchToSelect = (idx, prefillSearch = '') => {
    updateSongSlot(idx, {
      mode: 'select',
      searchKeyword: prefillSearch,
      selectedTitle: '',
      customTitle: '',
      customGenre: '',
      customDuration: ''
    });
  };

  const handlePickSuggestionSong = (idx, songObj) => {
    updateSongSlot(idx, {
      mode: 'select',
      searchKeyword: songObj.title || '',
      selectedTitle: songObj.title || '',
      customTitle: '',
      customGenre: '',
      customDuration: ''
    });
  };

  const getResolvedSongValue = (slot) => {
    if (slot.mode === 'custom') {
      return (slot.customTitle || '').trim();
    }
    return (slot.selectedTitle || '').trim();
  };

  const updateEditSongSlot = (idx, patch) => {
    setEditSongSlots((prev) =>
      prev.map((slot, i) => (i === idx ? { ...slot, ...patch } : slot))
    );
  };

  const handleEditSwitchToCustom = (idx) => {
    const currentSlot = editSongSlots[idx];
    const initialTitle = currentSlot.customTitle || currentSlot.searchKeyword || currentSlot.selectedTitle || '';
    updateEditSongSlot(idx, {
      mode: 'custom',
      selectedTitle: '',
      customTitle: initialTitle
    });
  };

  const handleEditSwitchToSelect = (idx, prefillSearch = '') => {
    updateEditSongSlot(idx, {
      mode: 'select',
      searchKeyword: prefillSearch,
      selectedTitle: '',
      customTitle: '',
      customGenre: '',
      customDuration: ''
    });
  };

  const handleEditPickSuggestionSong = (idx, songObj) => {
    updateEditSongSlot(idx, {
      mode: 'select',
      searchKeyword: songObj.title || '',
      selectedTitle: songObj.title || '',
      customTitle: '',
      customGenre: '',
      customDuration: ''
    });
  };

  const handleOpenEditTeamModal = (team) => {
    const details = Array.isArray(team.customSongDetails) ? team.customSongDetails : [];
    const findDetail = (priority) => details.find((d) => Number(d.priority) === priority) || null;

    setEditingTeam({
      ...team,
      teamName: team.teamName || team.name || '',
      kana: team.kana || '',
      profileText: team.profileText || '',
      photographer: team.photographer || '',
      remarks: team.remarks || '',
      members:
        Array.isArray(team.members) && team.members.length > 0
          ? team.members.map((m) => ({
              name: m.name || '',
              kana: m.kana || '',
              memberNo: m.memberNo || '',
              isUnder18: Boolean(m.isUnder18),
              birthDate: m.birthDate || '',
              guardianName: m.guardianName || ''
            }))
          : [createEmptyMember()]
    });

    setEditSongSlots([
      createEmptySongSlot(team.requestedSong1 || '', findDetail(1), songs),
      createEmptySongSlot(team.requestedSong2 || '', findDetail(2), songs),
      createEmptySongSlot(team.requestedSong3 || '', findDetail(3), songs)
    ]);
  };

  const handleEditTeamMemberChange = (index, field, value) => {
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
    if (editingTeam.members.length >= 15) return alert('メンバーは最大15名までです。');
    setEditingTeam({
      ...editingTeam,
      members: [...editingTeam.members, createEmptyMember()]
    });
  };

  const handleRemoveEditTeamMember = (index) => {
    if (!editingTeam) return;
    if (editingTeam.members.length <= 1) return alert('最低1名のメンバーが必要です。');
    setEditingTeam({
      ...editingTeam,
      members: editingTeam.members.filter((_, idx) => idx !== index)
    });
  };

  const handleSaveEditedTeam = async (e) => {
    e.preventDefault();
    if (!editingTeam) return;
    if (!(editingTeam.teamName || '').trim()) return alert('チーム名を入力してください。');
    if ((editingTeam.profileText || '').length > 150) {
      return alert('チームプロフィールは150文字以内で入力してください。');
    }

    for (let i = 0; i < editingTeam.members.length; i++) {
      const m = editingTeam.members[i];
      if (!m.name.trim()) return alert(`${i + 1}人目のメンバー名を入力してください。`);
      if (m.isUnder18 && !(m.birthDate || '').trim()) {
        return alert(`${i + 1}人目（${m.name}）は18歳以下のため、生年月日を入力してください。`);
      }
      if (m.isUnder18 && !(m.guardianName || '').trim()) {
        return alert(`${i + 1}人目（${m.name}）は18歳以下のため、保護者名を入力してください。`);
      }
    }

    const s1 = getResolvedSongValue(editSongSlots[0]);
    const s2 = getResolvedSongValue(editSongSlots[1]);
    const s3 = getResolvedSongValue(editSongSlots[2]);

    if (!s1 || !s2 || !s3) {
      return alert('第1希望〜第3希望の楽曲をすべて選択（または自由入力）してください。');
    }
    if (s1 === s2 || s1 === s3 || s2 === s3) {
      return alert('同じ曲を重複して選択することはできません。');
    }

    try {
      setSavingEditTeam(true);
      const today = new Date().toISOString().split('T')[0];

      const formattedMembers = editingTeam.members.map((m) => ({
        name: m.name.trim(),
        kana: (m.kana || '').trim(),
        memberNo: (m.memberNo || '').trim(),
        isUnder18: Boolean(m.isUnder18),
        birthDate: m.isUnder18 ? (m.birthDate || '').trim() : '',
        guardianName: m.isUnder18 ? (m.guardianName || '').trim() : ''
      }));

      const hasUnder18 = formattedMembers.some((m) => m.isUnder18);
      const customSongDetails = editSongSlots
        .map((slot, index) => {
          if (slot.mode !== 'custom') return null;
          return {
            priority: index + 1,
            title: (slot.customTitle || '').trim(),
            genre: (slot.customGenre || '').trim(),
            duration: (slot.customDuration || '').trim()
          };
        })
        .filter(Boolean);

      const teamDocRef = doc(db, 'events', eventId, 'teams', editingTeam.id);
      await updateDoc(teamDocRef, {
        teamName: editingTeam.teamName.trim(),
        kana: (editingTeam.kana || '').trim(),
        members: formattedMembers,
        memberCount: formattedMembers.length,
        hasUnder18,
        profileText: (editingTeam.profileText || '').trim(),
        requestedSong1: s1,
        requestedSong2: s2,
        requestedSong3: s3,
        customSongDetails,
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
    setMembers([createEmptyMember()]);
    setProfileText('');
    setSaveAsTemplate(false);
    setSongSlots([
      createEmptySongSlot(),
      createEmptySongSlot(),
      createEmptySongSlot()
    ]);
    setPhotographer('');
    setRemarks('');
    setIsAddTeamModalOpen(true);
  };

  const handleAdminAddTeam = async (e) => {
    e.preventDefault();
    if (!selectedLid) return alert('代表者を選択してください。');
    if (!teamName.trim()) return alert('チーム名を入力してください。');

    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (!m.name.trim()) return alert(`${i + 1}人目のメンバー名を入力してください。`);
      if (m.isUnder18 && !(m.birthDate || '').trim()) {
        return alert(`${i + 1}人目（${m.name}）は18歳以下のため、生年月日を入力してください。`);
      }
      if (m.isUnder18 && !(m.guardianName || '').trim()) {
        return alert(`${i + 1}人目（${m.name}）は18歳以下のため、保護者名を入力してください。`);
      }
    }

    const s1 = getResolvedSongValue(songSlots[0]);
    const s2 = getResolvedSongValue(songSlots[1]);
    const s3 = getResolvedSongValue(songSlots[2]);

    if (!s1 || !s2 || !s3) {
      return alert('第1希望〜第3希望の楽曲をすべて選択（または自由入力）してください。');
    }
    if (s1 === s2 || s1 === s3 || s2 === s3) {
      return alert('同じ曲を重複して選択することはできません。');
    }

    try {
      setSubmittingTeam(true);
      const today = new Date().toISOString().split('T')[0];
      const leaderObj = instructors.find((i) => (i.lid || i.id) === selectedLid);

      const formattedMembers = members.map((m) => ({
        name: m.name.trim(),
        kana: (m.kana || '').trim(),
        memberNo: (m.memberNo || '').trim(),
        isUnder18: Boolean(m.isUnder18),
        birthDate: m.isUnder18 ? (m.birthDate || '').trim() : '',
        guardianName: m.isUnder18 ? (m.guardianName || '').trim() : ''
      }));

      const hasUnder18 = formattedMembers.some((m) => m.isUnder18);

      const customSongDetails = songSlots
        .map((slot, index) => {
          if (slot.mode !== 'custom') return null;
          return {
            priority: index + 1,
            title: (slot.customTitle || '').trim(),
            genre: (slot.customGenre || '').trim(),
            duration: (slot.customDuration || '').trim()
          };
        })
        .filter(Boolean);

      const teamPayload = {
        teamName: teamName.trim(),
        kana: teamKana.trim(),
        leaderLid: selectedLid,
        leaderName: leaderObj?.name || '',
        leaderEmail: leaderObj?.email || '',
        members: formattedMembers,
        memberCount: formattedMembers.length,
        hasUnder18,
        requestedSong1: s1,
        requestedSong2: s2,
        requestedSong3: s3,
        customSongDetails,
        profileText: profileText.trim(),
        photographer: photographer.trim(),
        remarks: remarks.trim(),
        venue: '', section: '', order: '',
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
          teamName: teamName.trim(),
          kana: teamKana.trim(),
          leaderLid: selectedLid,
          members: formattedMembers,
          memberCount: formattedMembers.length,
          profileText: profileText.trim(),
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

  const filterSongsByKeyword = (keyword) => {
    const kw = (keyword || '').trim().toLowerCase();
    if (!kw) return songs;
    return songs.filter(
      (s) =>
        (s.title || '').toLowerCase().includes(kw) ||
        (s.discNo || '').toLowerCase().includes(kw) ||
        (s.genre || '').toLowerCase().includes(kw) ||
        (s.zinOrMm || '').toLowerCase().includes(kw)
    );
  };

  if (loading) {
    return <div style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>データを読み込んでいます...</div>;
  }

  if (!eventData) {
    return <div style={{ padding: '30px', textAlign: 'center', color: '#ef4444' }}>イベント情報が存在しません。</div>;
  }

  return (
    <div style={styles.container}>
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
                      <td style={styles.tdCenter}>{team.memberCount || 0}</td>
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
                            [未登録曲] {team.customSongDetails.map((c) =>
                              `第${c.priority}:${c.title}(${c.genre || 'ジャンル未入力'}${c.duration ? `/${c.duration}` : ''})`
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
                    required
                    style={styles.input}
                  />
                </label>
                <label style={{ ...styles.label, flex: 1 }}>
                  ふりがな
                  <input
                    type="text"
                    value={editingTeam.kana}
                    onChange={(e) => setEditingTeam({ ...editingTeam, kana: e.target.value })}
                    style={styles.input}
                  />
                </label>
              </div>

              <div style={styles.memberSectionHeader}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', color: '#1e293b' }}>
                  メンバー情報（現在 {editingTeam.members.length} / 15名）
                </h3>
                <button
                  type="button"
                  onClick={handleAddEditTeamMember}
                  style={styles.addMemberBtnSmall}
                >
                  + メンバー追加
                </button>
              </div>

              <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {editingTeam.members.map((m, idx) => (
                  <div key={idx} style={styles.memberCardMini}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#475569' }}>メンバー {idx + 1}</span>
                      {editingTeam.members.length > 1 && (
                        <button type="button" onClick={() => handleRemoveEditTeamMember(idx)} style={styles.removeRowBtn}>
                          削除
                        </button>
                      )}
                    </div>
                    <div style={styles.rowInputs}>
                      <input
                        type="text"
                        value={m.name}
                        onChange={(e) => handleEditTeamMemberChange(idx, 'name', e.target.value)}
                        placeholder="氏名 *"
                        required
                        style={{ ...styles.input, flex: 2 }}
                      />
                      <input
                        type="text"
                        value={m.kana}
                        onChange={(e) => handleEditTeamMemberChange(idx, 'kana', e.target.value)}
                        placeholder="フリガナ"
                        style={{ ...styles.input, flex: 2 }}
                      />
                      <input
                        type="text"
                        value={m.memberNo}
                        onChange={(e) => handleEditTeamMemberChange(idx, 'memberNo', e.target.value)}
                        placeholder="会員No"
                        style={{ ...styles.input, flex: 1 }}
                      />
                    </div>
                    <div style={{ marginTop: '6px' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="checkbox"
                          checked={m.isUnder18}
                          onChange={(e) => handleEditTeamMemberChange(idx, 'isUnder18', e.target.checked)}
                        />
                        18歳以下
                      </label>
                      {m.isUnder18 && (
                        <div style={styles.minorDetailBox}>
                          <div style={styles.rowInputs}>
                            <label style={{ ...styles.label, flex: 1 }}>
                              生年月日 <span style={styles.required}>*</span>
                              <input
                                type="date"
                                value={m.birthDate || ''}
                                onChange={(e) => handleEditTeamMemberChange(idx, 'birthDate', e.target.value)}
                                required={m.isUnder18}
                                style={styles.input}
                              />
                            </label>
                            <label style={{ ...styles.label, flex: 1 }}>
                              保護者名 <span style={styles.required}>*</span>
                              <input
                                type="text"
                                value={m.guardianName || ''}
                                onChange={(e) => handleEditTeamMemberChange(idx, 'guardianName', e.target.value)}
                                placeholder="例: 山田 花子"
                                required={m.isUnder18}
                                style={styles.input}
                              />
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <label style={styles.label}>
                チームプロフィール（最大150文字）
                <textarea
                  value={editingTeam.profileText}
                  onChange={(e) => setEditingTeam({ ...editingTeam, profileText: e.target.value })}
                  maxLength={150}
                  rows={3}
                  style={styles.textarea}
                />
                <span style={{ fontSize: '0.78rem', color: '#64748b', textAlign: 'right', fontWeight: 'normal' }}>
                  {(editingTeam.profileText || '').length} / 150 文字
                </span>
              </label>

              <hr style={{ border: '0', borderTop: '1px solid #e2e8f0', margin: '6px 0' }} />

              <h3 style={{ fontSize: '1rem', margin: '0 0 4px 0', color: '#1e293b' }}>
                希望楽曲の変更（第1〜第3希望・重複不可）
              </h3>

              {editSongSlots.map((slot, idx) => {
                const matchedSongs = filterSongsByKeyword(slot.searchKeyword);
                const similarSongs = slot.mode === 'custom' ? findSimilarSongs(slot.customTitle, songs) : [];

                return (
                  <div key={idx} style={styles.songSelectGroup}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <label style={{ ...styles.label, flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                        第{idx + 1}希望曲 <span style={styles.required}>*</span>
                        {slot.mode === 'custom' && (
                          <span style={styles.customBadge}>未登録曲（自由入力）</span>
                        )}
                      </label>

                      {slot.mode === 'select' ? (
                        <button
                          type="button"
                          onClick={() => handleEditSwitchToCustom(idx)}
                          style={styles.switchModeLinkBtn}
                        >
                          希望の曲が見つからないので自由入力する
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleEditSwitchToSelect(idx, slot.customTitle)}
                          style={styles.switchBackLinkBtn}
                        >
                          ← 登録済み楽曲から探すに戻る
                        </button>
                      )}
                    </div>

                    {slot.mode === 'select' ? (
                      <>
                        <input
                          type="text"
                          value={slot.searchKeyword}
                          onChange={(e) => updateEditSongSlot(idx, { searchKeyword: e.target.value })}
                          placeholder="曲名・DiscNo・ジャンルで検索して絞り込み..."
                          style={{ ...styles.input, marginBottom: '6px', fontSize: '0.85rem' }}
                        />
                        <select
                          value={slot.selectedTitle}
                          onChange={(e) => updateEditSongSlot(idx, { selectedTitle: e.target.value })}
                          required={slot.mode === 'select'}
                          style={styles.input}
                        >
                          <option value="">
                            {matchedSongs.length === 0 && slot.searchKeyword
                              ? '-- 該当する曲が見つかりません --'
                              : '-- 曲を選択してください --'}
                          </option>
                          {matchedSongs.map((s) => (
                            <option key={s.id} value={s.title}>
                              [{s.zinOrMm} Disc.{s.discNo}] {s.title}（{s.genre || '-'}）
                            </option>
                          ))}
                        </select>

                        {slot.searchKeyword.trim() && matchedSongs.length === 0 && (
                          <div style={styles.notFoundHint}>
                            「{slot.searchKeyword}」に一致する登録曲はありませんでした。
                            <button
                              type="button"
                              onClick={() => handleEditSwitchToCustom(idx)}
                              style={styles.inlineActionBtn}
                            >
                              この曲名で自由入力する →
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div style={styles.customSongBox}>
                        <div style={styles.rowInputs}>
                          <label style={{ ...styles.label, flex: 2 }}>
                            楽曲名 <span style={styles.required}>*</span>
                            <input
                              type="text"
                              value={slot.customTitle}
                              onChange={(e) => updateEditSongSlot(idx, { customTitle: e.target.value })}
                              placeholder="例: Baila Morena"
                              required={slot.mode === 'custom'}
                              style={styles.input}
                            />
                          </label>
                          <label style={{ ...styles.label, flex: 1 }}>
                            ジャンル <span style={styles.required}>*</span>
                            <input
                              type="text"
                              value={slot.customGenre}
                              onChange={(e) => updateEditSongSlot(idx, { customGenre: e.target.value })}
                              placeholder="例: Salsa / Reggaeton"
                              required={slot.mode === 'custom'}
                              style={styles.input}
                            />
                          </label>
                          <label style={{ ...styles.label, flex: 1 }}>
                            長さ（任意）
                            <input
                              type="text"
                              value={slot.customDuration}
                              onChange={(e) => updateEditSongSlot(idx, { customDuration: e.target.value })}
                              placeholder="例: 03:30"
                              style={styles.input}
                            />
                          </label>
                        </div>

                        {similarSongs.length > 0 && (
                          <div style={styles.suggestionBox}>
                            <div style={styles.suggestionTitle}>
                              💡 登録済み楽曲に似た曲名があります。もしかして：
                            </div>
                            <div style={styles.suggestionChips}>
                              {similarSongs.map((cand) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() => handleEditPickSuggestionSong(idx, cand)}
                                  style={styles.suggestionChipBtn}
                                >
                                  {cand.title}
                                  <span style={{ fontSize: '0.75rem', color: '#475569', marginLeft: '4px' }}>
                                    [{cand.zinOrMm || ''} {cand.discNo ? `Disc.${cand.discNo}` : ''}]
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <label style={styles.label}>
                撮影者（任意）:
                <input
                  type="text"
                  value={editingTeam.photographer || ''}
                  onChange={(e) => setEditingTeam({ ...editingTeam, photographer: e.target.value })}
                  placeholder="例: 山田 太郎"
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                要望・備考:
                <textarea
                  value={editingTeam.remarks}
                  onChange={(e) => setEditingTeam({ ...editingTeam, remarks: e.target.value })}
                  rows={2}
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

      {/* --- チーム追加モーダル --- */}
      {isAddTeamModalOpen && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContentLarge}>
            <h2 style={{ marginTop: 0, marginBottom: '15px' }}>管理者によるチームエントリー追加</h2>
            <form onSubmit={handleAdminAddTeam} style={styles.form}>
              <div style={styles.searchSelectBox}>
                <label style={styles.label}>
                  代表者検索（LID・名前・フリガナ）:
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
                <label style={styles.label}>
                  登録済みチームテンプレートを呼び出す:
                  <select
                    value={selectedTemplateId}
                    onChange={handleSelectTemplate}
                    style={styles.input}
                  >
                    <option value="">-- テンプレートを使わず新規入力する --</option>
                    {instructorTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.teamName || t.name}（メンバー {t.members?.length || 0}名）
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div style={styles.rowInputs}>
                <label style={{ ...styles.label, flex: 1 }}>
                  チーム名 <span style={styles.required}>*</span>
                  <input
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    required
                    style={styles.input}
                  />
                </label>
                <label style={{ ...styles.label, flex: 1 }}>
                  ふりがな
                  <input
                    type="text"
                    value={teamKana}
                    onChange={(e) => setTeamKana(e.target.value)}
                    style={styles.input}
                  />
                </label>
              </div>

              <div style={styles.memberSectionHeader}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', color: '#1e293b' }}>
                  メンバー情報（最大15名）
                </h3>
                <button
                  type="button"
                  onClick={handleAddMemberRow}
                  style={styles.addMemberBtnSmall}
                >
                  + メンバー追加
                </button>
              </div>

              <div style={{ maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {members.map((m, idx) => (
                  <div key={idx} style={styles.memberCardMini}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#475569' }}>メンバー {idx + 1}</span>
                      {members.length > 1 && (
                        <button type="button" onClick={() => handleRemoveMemberRow(idx)} style={styles.removeRowBtn}>
                          削除
                        </button>
                      )}
                    </div>
                    <div style={styles.rowInputs}>
                      <input
                        type="text"
                        value={m.name}
                        onChange={(e) => handleMemberChange(idx, 'name', e.target.value)}
                        placeholder="氏名 *"
                        required
                        style={{ ...styles.input, flex: 2 }}
                      />
                      <input
                        type="text"
                        value={m.kana}
                        onChange={(e) => handleMemberChange(idx, 'kana', e.target.value)}
                        placeholder="フリガナ"
                        style={{ ...styles.input, flex: 2 }}
                      />
                      <input
                        type="text"
                        value={m.memberNo}
                        onChange={(e) => handleMemberChange(idx, 'memberNo', e.target.value)}
                        placeholder="会員No"
                        style={{ ...styles.input, flex: 1 }}
                      />
                    </div>
                    <div style={{ marginTop: '4px' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="checkbox"
                          checked={m.isUnder18}
                          onChange={(e) => handleMemberChange(idx, 'isUnder18', e.target.checked)}
                        />
                        18歳以下
                      </label>
                      {m.isUnder18 && (
                        <div style={styles.minorDetailBox}>
                          <div style={styles.rowInputs}>
                            <label style={{ ...styles.label, flex: 1 }}>
                              生年月日 <span style={styles.required}>*</span>
                              <input
                                type="date"
                                value={m.birthDate || ''}
                                onChange={(e) => handleMemberChange(idx, 'birthDate', e.target.value)}
                                required={m.isUnder18}
                                style={styles.input}
                              />
                            </label>
                            <label style={{ ...styles.label, flex: 1 }}>
                              保護者名 <span style={styles.required}>*</span>
                              <input
                                type="text"
                                value={m.guardianName || ''}
                                onChange={(e) => handleMemberChange(idx, 'guardianName', e.target.value)}
                                placeholder="例: 山田 花子"
                                required={m.isUnder18}
                                style={styles.input}
                              />
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <label style={styles.label}>
                チームプロフィール（最大150文字）
                <textarea
                  value={profileText}
                  onChange={(e) => setProfileText(e.target.value)}
                  maxLength={150}
                  rows={2}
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

              <hr style={{ border: '0', borderTop: '1px solid #e2e8f0', margin: '10px 0' }} />

              <h3 style={{ fontSize: '1rem', margin: '0 0 5px 0', color: '#1e293b' }}>
                希望曲の選択（すべて必須・まずは登録曲から検索してください）
              </h3>

              {songSlots.map((slot, idx) => {
                const matchedSongs = filterSongsByKeyword(slot.searchKeyword);
                const similarSongs = slot.mode === 'custom' ? findSimilarSongs(slot.customTitle, songs) : [];

                return (
                  <div key={idx} style={styles.songSelectGroup}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <label style={{ ...styles.label, flexDirection: 'row', alignItems: 'center', gap: '4px' }}>
                        第{idx + 1}希望曲 <span style={styles.required}>*</span>
                        {slot.mode === 'custom' && (
                          <span style={styles.customBadge}>未登録曲（自由入力）</span>
                        )}
                      </label>

                      {slot.mode === 'select' ? (
                        <button
                          type="button"
                          onClick={() => handleSwitchToCustom(idx)}
                          style={styles.switchModeLinkBtn}
                        >
                          希望の曲が見つからないので自由入力する
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSwitchToSelect(idx, slot.customTitle)}
                          style={styles.switchBackLinkBtn}
                        >
                          ← 登録済み楽曲から探すに戻る
                        </button>
                      )}
                    </div>

                    {slot.mode === 'select' ? (
                      <>
                        <input
                          type="text"
                          value={slot.searchKeyword}
                          onChange={(e) => updateSongSlot(idx, { searchKeyword: e.target.value })}
                          placeholder="曲名・DiscNo・ジャンルで検索して絞り込み..."
                          style={{ ...styles.input, marginBottom: '6px', fontSize: '0.85rem' }}
                        />
                        <select
                          value={slot.selectedTitle}
                          onChange={(e) => updateSongSlot(idx, { selectedTitle: e.target.value })}
                          required={slot.mode === 'select'}
                          style={styles.input}
                        >
                          <option value="">
                            {matchedSongs.length === 0 && slot.searchKeyword
                              ? '-- 該当する曲が見つかりません --'
                              : '-- 曲を選択してください --'}
                          </option>
                          {matchedSongs.map((s) => (
                            <option key={s.id} value={s.title}>
                              [{s.zinOrMm} Disc.{s.discNo}] {s.title}（{s.genre || '-'}）
                            </option>
                          ))}
                        </select>

                        {slot.searchKeyword.trim() && matchedSongs.length === 0 && (
                          <div style={styles.notFoundHint}>
                            「{slot.searchKeyword}」に一致する登録曲はありませんでした。
                            <button
                              type="button"
                              onClick={() => handleSwitchToCustom(idx)}
                              style={styles.inlineActionBtn}
                            >
                              この曲名で自由入力する →
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div style={styles.customSongBox}>
                        <div style={styles.rowInputs}>
                          <label style={{ ...styles.label, flex: 2 }}>
                            楽曲名 <span style={styles.required}>*</span>
                            <input
                              type="text"
                              value={slot.customTitle}
                              onChange={(e) => updateSongSlot(idx, { customTitle: e.target.value })}
                              placeholder="例: Baila Morena"
                              required={slot.mode === 'custom'}
                              style={styles.input}
                            />
                          </label>
                          <label style={{ ...styles.label, flex: 1 }}>
                            ジャンル <span style={styles.required}>*</span>
                            <input
                              type="text"
                              value={slot.customGenre}
                              onChange={(e) => updateSongSlot(idx, { customGenre: e.target.value })}
                              placeholder="例: Salsa / Reggaeton"
                              required={slot.mode === 'custom'}
                              style={styles.input}
                            />
                          </label>
                          <label style={{ ...styles.label, flex: 1 }}>
                            長さ（任意）
                            <input
                              type="text"
                              value={slot.customDuration}
                              onChange={(e) => updateSongSlot(idx, { customDuration: e.target.value })}
                              placeholder="例: 03:30"
                              style={styles.input}
                            />
                          </label>
                        </div>

                        {similarSongs.length > 0 && (
                          <div style={styles.suggestionBox}>
                            <div style={styles.suggestionTitle}>
                              💡 登録済み楽曲に似た曲名があります。もしかして：
                            </div>
                            <div style={styles.suggestionChips}>
                              {similarSongs.map((cand) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() => handlePickSuggestionSong(idx, cand)}
                                  style={styles.suggestionChipBtn}
                                >
                                  {cand.title}
                                  <span style={{ fontSize: '0.75rem', color: '#475569', marginLeft: '4px' }}>
                                    [{cand.zinOrMm || ''} {cand.discNo ? `Disc.${cand.discNo}` : ''}]
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <label style={styles.label}>
                撮影者（任意）:
                <input
                  type="text"
                  value={photographer}
                  onChange={(e) => setPhotographer(e.target.value)}
                  placeholder="例: 山田 太郎"
                  style={styles.input}
                />
              </label>

              <label style={styles.label}>
                要望・備考（例: 午後は予定あり、〇〇チームと代表者が同じ 等）:
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={2}
                  placeholder="特記事項があれば入力してください"
                  style={styles.textarea}
                />
              </label>

              <div style={styles.modalActions}>
                <button type="button" onClick={() => setIsAddTeamModalOpen(false)} style={styles.cancelBtn}>キャンセル</button>
                <button type="submit" disabled={submittingTeam} style={styles.submitBtn}>
                  {submittingTeam ? '登録中...' : 'チームをエントリーする'}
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
                <div style={styles.memberNoteText}>※代表者は除く</div>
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
  under18Badge: { display: 'inline-block', backgroundColor: '#fef3c7', color: '#b45309', fontSize: '0.75rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', marginLeft: '6px' },
  memberHitBadge: { marginTop: '4px', fontSize: '0.76rem', color: '#1e40af', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', padding: '2px 6px', display: 'inline-block', fontWeight: 'normal' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 },
  modalContent: { background: '#ffffff', padding: '30px', borderRadius: '12px', width: '540px', maxWidth: '94%', maxHeight: '90vh', overflowY: 'auto' },
  modalContentLarge: { background: '#ffffff', padding: '30px', borderRadius: '12px', width: '740px', maxWidth: '94%', maxHeight: '90vh', overflowY: 'auto' },
  form: { display: 'flex', flexDirection: 'column', gap: '12px' },
  label: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.88rem', fontWeight: 'bold', color: '#334155' },
  required: { color: '#ef4444' },
  input: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: 'normal' },
  textarea: { padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontFamily: 'sans-serif' },
  instructorListBox: { border: '1px solid #cbd5e1', borderRadius: '6px', padding: '10px 12px', maxHeight: '150px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', backgroundColor: '#f8fafc', fontWeight: 'normal' },
  instructorCheckboxLabel: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', color: '#1e293b', cursor: 'pointer' },
  memberNoteText: { fontSize: '0.8rem', color: '#64748b', marginTop: '4px', fontWeight: 'normal' },
  searchSelectBox: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '10px' },
  rowInputs: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
  memberSectionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' },
  addMemberBtnSmall: { padding: '4px 10px', backgroundColor: '#eff6ff', color: '#2563eb', border: '1px solid #2563eb', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' },
  memberCardMini: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '8px' },
  minorDetailBox: { marginTop: '8px', padding: '10px', backgroundColor: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '6px' },
  removeRowBtn: { backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: '4px', fontSize: '0.75rem', padding: '2px 6px', cursor: 'pointer' },
  songSelectGroup: { backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px', borderRadius: '8px' },
  customBadge: { backgroundColor: '#fef3c7', color: '#b45309', fontSize: '0.72rem', padding: '2px 6px', borderRadius: '4px', marginLeft: '6px' },
  switchModeLinkBtn: { background: 'none', border: 'none', color: '#64748b', fontSize: '0.78rem', textDecoration: 'underline', cursor: 'pointer', padding: 0 },
  switchBackLinkBtn: { background: 'none', border: 'none', color: '#2563eb', fontSize: '0.8rem', fontWeight: 'bold', textDecoration: 'underline', cursor: 'pointer', padding: 0 },
  notFoundHint: { marginTop: '8px', padding: '8px 10px', backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '6px', fontSize: '0.82rem', color: '#92400e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' },
  inlineActionBtn: { backgroundColor: '#f6b179', color: '#1e293b', border: 'none', borderRadius: '4px', padding: '4px 10px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' },
  customSongBox: { backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '10px' },
  suggestionBox: { backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '6px', padding: '8px 10px' },
  suggestionTitle: { fontSize: '0.8rem', fontWeight: 'bold', color: '#1e40af', marginBottom: '6px' },
  suggestionChips: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  suggestionChipBtn: { backgroundColor: '#ffffff', border: '1px solid #93c5fd', borderRadius: '16px', padding: '4px 10px', fontSize: '0.8rem', fontWeight: 'bold', color: '#1e3a8a', cursor: 'pointer' },
  modalActions: { display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px' },
  cancelBtn: { padding: '8px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' },
  submitBtn: { padding: '8px 16px', borderRadius: '6px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }
};

export default EventDetailPage;