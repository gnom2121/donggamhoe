// Claude에 올리는 「동감회」 사본을 index.html에서 만든다. 사본은 손으로 고치지 않는다.
// 실행: node tools/claude-copy.js 만들파일.html
const fs=require('fs'),path=require('path'),here=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
let html=here('../index.html');
/* 바꿀 곳이 꼭 한 군데가 아니면 멈춘다: index.html이 바뀌어 맞지 않는 사본이 나오는 것을 막는다 */
function swap(what,from,to){
  const n=html.split(from).length-1;if(n!==1)throw new Error(`${what}: 바꿀 곳이 ${n}군데`);
  html=html.replace(from,()=>to);
}
swap('설치용 머리말(manifest, 아이콘)',/<meta name="theme-color"[\s\S]*?(?=<link rel="stylesheet")/,'');
swap('권한 표시','</style>\n</head>','</style>\n<script type="application/json" id="claude-artifacts-manifest">{"permissions": []}</script>\n</head>');
swap('설치 단추','<div class="hbtn">','<div class="hbtn"><button id="inst" class="tip" type="button" hidden></button>');
swap('공유 기록 서버',/const SYNC_URL='[^']+';/,"const SYNC_URL='';"); // Claude 안에서는 바깥 서버에 연결할 수 없다
swap('서비스 워커',/<script>if\('serviceWorker'.*<\/script>/,`<script>\n${here('claude-install.js').replace(/^\/\*.*\*\/\n/,'')}</script>`);
fs.writeFileSync(process.argv[2],html);
