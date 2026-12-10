// 개인정보 처리방침 페이지: 운영자 연락처와 보관 기간을 서버 설정(/api/config)에서 읽어 채운다
(async () => {
  const box = document.getElementById('contactBox');
  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    const c = await r.json();
    const contact = String(c.contact || '').trim();
    box.textContent = '';
    if (!contact){
      box.textContent = '아직 등록되지 않았어요.';
    } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)){
      const a = document.createElement('a');
      a.href = 'mailto:' + contact;
      a.textContent = contact;
      box.append(a);
    } else if (/^https:\/\/\S+$/.test(contact)){
      const a = document.createElement('a');
      a.href = contact; a.rel = 'noopener'; a.textContent = contact;
      box.append(a);
    } else {
      box.textContent = contact;
    }
    if (c.inactiveDays) document.getElementById('inactive').textContent = `${c.inactiveDays}일`;
    if (c.version) document.getElementById('ver').textContent = c.version;
  } catch (e){
    box.textContent = '지금은 불러올 수 없어요. 잠시 뒤 다시 열어 주세요.';
  }
})();
