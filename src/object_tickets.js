// Three different objects, drawn in their own proportions and print languages.
// The railway tickets have their own period-specific renderer in rail_ticket.js.
const svg=(w,h,body)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" style="stroke:none;fill:none" aria-hidden="true">'+body+'</svg>';
function bars(x,y,width,height){
  let out='',at=0;
  for(let n=0;at<width;n++){const w=[2,1,3,1,2,4,1,1,3][n%9];out+='<rect x="'+(x+at)+'" y="'+y+'" width="'+Math.min(w,width-at)+'" height="'+height+'"/>';at+=w+([1,2,1,3,2][n%5]);}
  return out;
}
export const objectRatios={note:330/470,ticket:290/650,boarding:340/780};
export function objectTicket(kind,interactive=false){
  if(kind==='note')return svg(470,330,`
    <defs>
      <linearGradient id="note-paper" x1="0" y1="0" x2=".85" y2="1">
        <stop stop-color="#fbf0d2"/>
        <stop offset=".45" stop-color="#f5e6c0"/>
        <stop offset=".8" stop-color="#ebd6a6"/>
        <stop offset="1" stop-color="#dfc58e"/>
      </linearGradient>
      <radialGradient id="note-age" cx=".5" cy=".48" r=".62">
        <stop offset=".55" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="1" stop-color="#8a6838" stop-opacity=".15"/>
      </radialGradient>
      <linearGradient id="note-curl-back" x1="0" y1="1" x2="1" y2="0">
        <stop stop-color="#fff8e5"/>
        <stop offset=".55" stop-color="#f2dfb8"/>
        <stop offset="1" stop-color="#d7bc8a"/>
      </linearGradient>
    </defs>
    <path d="M8 8L57 4 89 8 135 5 170 7 211 4 259 7 307 4 350 7 412 5 462 47 464 99 461 142 465 190 461 227 464 272 461 321 420 326 376 322 332 325 286 321 238 326 192 322 151 325 105 322 58 325 9 319 10 271 6 225 9 177 5 130 8 79Z" fill="url(#note-paper)"/>
    <path d="M8 8L57 4 89 8 135 5 170 7 211 4 259 7 307 4 350 7 412 5 462 47 464 99 461 142 465 190 461 227 464 272 461 321 420 326 376 322 332 325 286 321 238 326 192 322 151 325 105 322 58 325 9 319 10 271 6 225 9 177 5 130 8 79Z" fill="url(#note-age)"/>
    <!-- Vertical & horizontal pocket-fold creases + corner wrinkle shadows -->
    <path d="M231 6Q227 166 236 324" stroke="#9b7d4c" stroke-width="1.3" opacity=".26"/>
    <path d="M234 6Q230 166 239 324" stroke="#fffbf0" stroke-width="1.1" opacity=".72"/>
    <path d="M8 168Q234 163 463 171" stroke="#9b7d4c" stroke-width="1" opacity=".16"/>
    <path d="M8 170Q234 165 463 173" stroke="#fffbf0" stroke-width=".9" opacity=".52"/>
    <path d="M10 278Q28 296 54 322" stroke="#9b7d4c" stroke-width="1.4" opacity=".18"/>
    <path d="M12 280Q30 298 56 322" stroke="#fff9e8" stroke-width="1" opacity=".45"/>
    <path d="M406 323Q434 308 461 286" stroke="#9b7d4c" stroke-width="1.2" opacity=".16"/>
    <path d="M14 54Q34 30 62 12" stroke="#9b7d4c" stroke-width="1" opacity=".12"/>
    <!-- Dimensional dog-ear corner curl -->
    <path d="M412 5L407 52 462 47Z" fill="#7c5e34" opacity=".24"/>
    <path d="M412 5Q416 40 462 47L413 43Z" fill="#a88652" opacity=".18"/>
    <path d="M412 5L417 41 462 47Z" fill="url(#note-curl-back)"/>
    <path d="M412 5L417 41 462 47" stroke="#d1b582" stroke-width=".7" opacity=".7"/>
    <g stroke="#a99876" opacity=".18"><path d="M30 96L439 96M30 156L439 156M30 216L439 216M30 276L439 276"/></g>
    <g fill="#323532" font-family="NoteHand,KaiTi,STKaiti,cursive" letter-spacing="1">
      <text x="44" y="80" font-size="32" transform="rotate(-1.6 44 80)">阿穗：</text>
      <text x="44" y="144" font-size="26" transform="rotate(-1.1 44 144)">田里最饱的那把谷留着做种了，</text>
      <text x="42" y="204" font-size="25" transform="rotate(-1.8 42 204)">去县城好好念书，秋收记得回家。</text>
      <text x="352" y="272" font-size="36" transform="rotate(-3.2 352 272)">妈</text>
    </g>
    <path d="M49 302Q35 291 45 276" stroke="#ac8356" stroke-width="2.5" opacity=".13"/>
  `);
  if(kind==='ticket')return svg(650,290,`
    <defs>
      <pattern id="cinema-fibre" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 1L6 2" stroke="#8b3c33" stroke-width=".4" opacity=".08"/></pattern>
      <radialGradient id="cinema-age" cx=".5" cy=".5" r=".65"><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#8b4d32" stop-opacity=".14"/></radialGradient>
    </defs>
    <path d="M7 3H493A11 11 0 0 0 515 3H643V287H515A11 11 0 0 0 493 287H7Z" fill="#f0ddba"/>
    <path d="M7 3H493A11 11 0 0 0 515 3H643V287H515A11 11 0 0 0 493 287H7Z" fill="url(#cinema-fibre)"/>
    <path d="M7 3H493A11 11 0 0 0 515 3H643V287H515A11 11 0 0 0 493 287H7Z" fill="url(#cinema-age)"/>
    <path d="M501 14V276" stroke="#854b35" stroke-width="3" opacity=".08"/>
    <g fill="none" stroke="#9f4135"><path d="M20 17H490M519 17H630V273H519M490 273H20Z" stroke-width="1.5"/><path d="M25 23H483M523 23H624V267H523M483 267H25Z" stroke-width=".5"/><path d="M504 21V270" stroke-dasharray="3 5"/></g>
    <g font-family="SimSun,serif" fill="#943e34">
      <text x="254" y="56" text-anchor="middle" font-size="30" letter-spacing="7">东街电影院</text>
      <path d="M46 72H462" stroke="#943e34"/>
      <text x="254" y="112" text-anchor="middle" font-size="22" letter-spacing="9">《秋信》入场券</text>
      <text x="54" y="155" font-size="20">一九九六年秋</text>
      <text x="54" y="201" font-size="31">伍排　壹座</text>
      <text x="333" y="198" font-size="21">晚场 19:30</text>
      <path d="M46 221H462" stroke="#943e34" opacity=".6"/>
      <text x="54" y="249" font-size="18">票价　叁元整</text>
      <text x="454" y="249" text-anchor="end" font-size="18">凭券入场 · 对号入座</text>
      <text x="572" y="53" text-anchor="middle" font-size="19">副　券</text>
      <text x="572" y="103" text-anchor="middle" font-size="21">伍排</text>
      <text x="572" y="135" text-anchor="middle" font-size="21">壹座</text>
      <text x="572" y="184" text-anchor="middle" font-size="17">晚场 19:30</text>
      <text x="572" y="213" text-anchor="middle" font-size="17">入场撕验</text>
      <text x="572" y="248" text-anchor="middle" font-family="Courier New,monospace" font-size="17">No.018639</text>
    </g>
    ${interactive?'<rect data-grip="" x="504" y="3" width="139" height="284" fill="transparent"/>':''}
    <g transform="rotate(-12 419 143)" fill="none" stroke="#ab4b3a" opacity=".7"><ellipse cx="419" cy="145" rx="34" ry="26"/><text x="419" y="150" text-anchor="middle" fill="#ab4b3a" stroke="none" font-family="SimSun,serif" font-size="15">售票专用</text></g>
  `);
  if(kind==='boarding')return svg(780,340,`
    <defs><clipPath id="boarding-edge"><rect width="780" height="340" rx="14"/></clipPath></defs>
    <g clip-path="url(#boarding-edge)">
      <rect width="780" height="340" fill="#eff4f3"/>
      <path d="M0 0H780V66H0Z" fill="#112e40"/>
      <path d="M0 66H780V70H0Z" fill="#76b9b3"/>
      <path d="M587 70H780V340H587Z" fill="#dde9e8"/>
      <g fill="none" stroke="#83acae" opacity=".35"><ellipse cx="473" cy="179" rx="94" ry="65" transform="rotate(-35 473 179)"/><ellipse cx="473" cy="179" rx="62" ry="65"/><path d="M379 179H566M473 113V244"/></g>
      <g font-family="Microsoft YaHei,PingFang SC,sans-serif">
        <g fill="#e8f3f1"><text x="30" y="43" font-size="24" letter-spacing="3">星河港</text><text x="152" y="43" font-size="15" letter-spacing="2">XINGHE SPACEPORT</text><text x="747" y="41" text-anchor="end" font-size="19">登船牌 / BOARDING PASS</text></g>
        <g fill="#52717c" font-size="15" letter-spacing="1"><text x="30" y="103">出发</text><text x="320" y="103">抵达</text></g>
        <g fill="#173a4b" font-size="44" font-weight="500"><text x="28" y="152">地球</text><text x="312" y="152" font-size="36">月面广寒站</text></g>
        <g fill="#52717c" font-size="16" letter-spacing="2"><text x="31" y="178">EARTH</text><text x="320" y="178">GUANGHAN · MOON</text></g>
        <path d="M159 135H282M269 128L282 135 269 142" stroke="#568e95" stroke-width="2" fill="none"/>
        <g fill="#52717c" font-size="15"><text x="30" y="213">旅客</text><text x="241" y="213">航次</text><text x="418" y="213">登船时间</text></g>
        <g fill="#173a4b" font-size="23"><text x="30" y="245">小满</text><text x="241" y="245" font-family="Consolas,monospace">SH 001</text><text x="418" y="245" font-family="Consolas,monospace">06:30</text></g>
        <path d="M30 264H553" stroke="#b8cccc"/>
        <g fill="#173a4b">${bars(31,281,235,31)}</g>
        <text x="292" y="300" fill="#52717c" font-family="Consolas,monospace" font-size="15">SH001 / EAR-XHE / 08A</text>
        <text x="292" y="321" fill="#52717c" font-size="15">2049.09.01 · 星河号</text>
        <g fill="#52717c" font-size="15"><text x="612" y="103">登船凭证</text><text x="612" y="166">舱门</text><text x="612" y="242">座位</text></g>
        <text x="612" y="134" fill="#173a4b" font-size="21">小满</text><text x="752" y="134" text-anchor="end" fill="#52717c" font-size="15">XIAOMAN</text>
        <g fill="#173a4b" font-family="Consolas,monospace" font-size="36"><text x="612" y="207">03</text><text x="612" y="284">08A</text></g>
        <text x="612" y="321" fill="#52717c" font-size="15" letter-spacing="2">SH 001</text>
      </g>
      <path d="M587 79V332" stroke="#8aa4ac" stroke-dasharray="4 5"/>
      <circle cx="587" cy="0" r="10" fill="#0a1c27"/><circle cx="587" cy="340" r="10" fill="#0a1c27"/>
    </g>
  `);
  return '';
}
