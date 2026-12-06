/* 아이콘·기분 표정·캐릭터 연결 */
(() => {
const paths={
home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="M9 21v-8h6v8"/>',
grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
network:'<circle cx="12" cy="5" r="3"/><circle cx="5" cy="18" r="3"/><circle cx="19" cy="18" r="3"/><path d="m10 8-4 7m8-7 4 7M8 18h8"/>',
users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6m1 4a5 5 0 0 1 3 5"/>',
note:'<path d="M13 4H5a2 2 0 0 0-2 2v14a1 1 0 0 0 1 1h14a2 2 0 0 0 2-2v-8"/><path d="m9 15 1-4L19 2l3 3-9 9Zm7-10 3 3"/>',
settings:'<path d="m9 3-1 3-3 1 1 4-2 2 3 3v3h4l2 2 3-3 3-1-1-4 2-2-3-3V4h-4Z"/><circle cx="12" cy="12" r="3"/>',
arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
chevron:'<path d="m9 5 7 7-7 7"/>',
down:'<path d="m6 9 6 6 6-6"/>',
check:'<path d="m5 12 4 4L19 6"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
close:'<path d="m6 6 12 12M6 18 18 6"/>',
search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
bell:'<path d="M5 16h14l-2-3V9a5 5 0 0 0-10 0v4ZM10 20h4"/>',
heart:'<path d="M20 5c-3-3-7-1-8 2-1-3-5-5-8-2-4 5 1 9 8 15 7-6 12-10 8-15Z"/>',
sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
leaf:'<path d="M5 20C1 6 14 2 21 3c0 13-7 18-16 17Zm0 0L16 9"/>',
chat:'<path d="M21 11a8 8 0 0 1-8 8H8l-5 3V7a4 4 0 0 1 4-4h6a8 8 0 0 1 8 8Z"/><path d="M7 9h9M7 13h6"/>',
shield:'<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Z"/><path d="m8 12 3 3 5-6"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 11h18"/>',
download:'<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
back:'<path d="M19 12H5m5-5-5 5 5 5"/>',
send:'<path d="m3 3 19 9-19 9 4-9Zm4 9h15"/>',
spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
help:'<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 1 1 4 4v3m0 3h.01"/>',
logout:'<path d="M10 3H4v18h6m-1-9h13m-4-4 4 4-4 4"/>',
mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"/>',
stop:'<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
volume:'<path d="M4 9v6h4l5 4V5L8 9Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
mute:'<path d="M4 9v6h4l5 4V5L8 9Z"/><path d="m17 9 5 6m0-6-5 6"/>'
};
const icon=(name,size=20)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.spark}</svg>`;
const brand=`<svg width="40" height="40" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="14" fill="#284bb7"/><path d="M17 15h16a6 6 0 0 1 6 6v7a5 5 0 0 1-5 5v5l-7-5H17Z" fill="#ffad78"/><path d="M10 10h18a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-9l-8 6v-6a6 6 0 0 1-6-6v-8a6 6 0 0 1 5-6Z" fill="#fff8e6"/><g fill="#284bb7"><circle cx="13" cy="20" r="1.75"/><circle cx="20" cy="20" r="1.75"/><circle cx="27" cy="20" r="1.75"/></g></svg>`;
const moodColors=['','#b9584a','#e59f85','#e2e1d8','#7cc2ab','#2f8a78'];
const moodLabels=['','많이 힘들어','조금 속상해','그냥 그래','괜찮아','아주 좋아'];
function mood(n,size=34){return `<svg class="mood-face" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="${moodColors[n]}"/><path d="M13 16v2m14-2v2" stroke="${n===1||n===5?'#fffdf6':'#4b5045'}" stroke-width="2.3" stroke-linecap="round"/><path d="${n<3?'M14 27q6-7 12 0':n===3?'M15 25h10':n===4?'M14 23q6 7 12 0':'M13 23q7 12 14 0Z'}" fill="${n===5?'#fbf7e8':'none'}" stroke="${n===1||n===5?'#fffdf6':'#4b5045'}" stroke-width="1.8" stroke-linecap="round"/></svg>`}
function animal(type='hamster',size=120,interactive=true){return window.ClassGyeolCharacters.html(type,size,interactive)}
window.ClassGyeolIcons={icon,brand,mood,moodColors,moodLabels,animal};
})();
