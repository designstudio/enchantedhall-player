'use strict';

let player = null, apiReady = false, ready = false, state = null, received = 0, loadedEpoch = null;
let autoplayBlocked = false, expanded = false;
let personal = 100, lastSeek = 0, lastSeekSerial = null, startedEpoch = null, playlistEpoch = null, failedEpoch = null;
const emit = (name, data) => { if (typeof callEvent === 'function') callEvent(`music:${name}`, JSON.stringify(data ?? null)); };
function status(message) {
  document.getElementById('status').textContent = message;
  emit('remoteStatus', { message, debug: 'Player oficial do YouTube' });
}
function source() {
  const match = /^youtube\/(video|playlist)\/([A-Za-z0-9_-]+)$/.exec(state?.current?.url || '');
  return match ? { kind: match[1], id: match[2] } : null;
}
function position() { return Math.max(0, state.position + (state.playing ? (performance.now() - received) / 1000 : 0)); }
function sync(force = false) {
  const item = source();
  if (!ready || !item) return;
  if (failedEpoch === state.epoch) return;
  if (loadedEpoch !== state.epoch) {
    loadedEpoch = state.epoch;
    lastSeekSerial = state.seekSerial;
    startedEpoch = playlistEpoch = null;
    autoplayBlocked = false;
    player.setVolume(0);
    if (item.kind === 'playlist') player.cuePlaylist({ listType: 'playlist', list: item.id, index: 0 });
    else player.cueVideoById({ videoId: item.id, startSeconds: position() });
    return;
  }
  if (item.kind === 'playlist') {
    if (state.leader && playlistEpoch !== state.epoch) {
      const ids = player.getPlaylist();
      if (Array.isArray(ids) && ids.length) {
        playlistEpoch = state.epoch;
        emit('youtubePlaylist', { epoch: state.epoch, ids: ids.slice(0, 100), total: ids.length });
      }
    }
    return;
  }
  const shouldPlay = state.gain > 0 && (state.playing || (state.preparing && state.leader));
  player.setVolume(Math.round(Math.max(0, Math.min(100, state.gain * state.volume * personal / 100))));
  const mode = player.getPlayerState();
  if (!shouldPlay) {
    if (mode === 1 || mode === 3) player.pauseVideo();
    return;
  }
  const duration = player.getDuration();
  const desired = duration > 0 ? Math.min(position(), Math.max(0, duration - .1)) : position();
  if (mode === 1 && (force || state.seekSerial !== lastSeekSerial || (Math.abs(player.getCurrentTime() - desired) > 3 && Date.now() - lastSeek > 7000))) {
    if (Math.abs(player.getCurrentTime() - desired) > .3) { player.seekTo(desired, true); lastSeek = Date.now(); }
    lastSeekSerial = state.seekSerial;
  }
  if (!autoplayBlocked && [2, 5, -1].includes(mode)) player.playVideo();
  if (mode === 1 && state.leader && state.preparing && duration > 0 && startedEpoch !== state.epoch && player.getVideoUrl().includes('v='+item.id)) {
    startedEpoch = state.epoch;
    emit('youtubeStarted', { epoch: state.epoch, duration, videoId: item.id });
  }
}
function setupPlayer() {
  const item = source();
  if (!apiReady || player || !item) return;
  const playerVars = { playsinline: 1, origin: location.origin };
  if (item.kind === 'playlist') Object.assign(playerVars, { listType: 'playlist', list: item.id });
  player = new YT.Player('player', {
    host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
    ...(item.kind === 'video' ? {videoId:item.id} : {}),
    playerVars,
    events: {
      onReady: () => { ready = true; status('YouTube conectado'); sync(); },
      onStateChange: event => {
        if (event.data === 1) status('Reproduzindo no YouTube');
        if (event.data === 0 && state?.leader && state.playing && source()?.kind === 'video') emit('youtubeEnded', { epoch: state.epoch });
        if (event.data === 5) sync();
      },
      onAutoplayBlocked: () => { autoplayBlocked = true; status('Abra os controles do YouTube no /music e clique em Reproduzir.'); },
      onError: event => {
        failedEpoch = state?.epoch;
        const messages = { 2: 'Link inválido', 5: 'Falha de reprodução HTML5', 100: 'Vídeo privado ou indisponível', 101: 'Incorporação desativada pelo autor', 150: 'Incorporação desativada pelo autor', 153: 'YouTube recusou a identificação do navegador' };
        status(`YouTube ${event.data}: ${messages[event.data] || 'Erro de reprodução'}`);
        if (state?.leader) emit('youtubeError', { epoch: state.epoch, code: event.data });
      }
    }
  });
}
window.onYouTubeIframeAPIReady = () => { apiReady = true; setupPlayer(); };
window.addEventListener('music:audio', event => { const old=state; state = event.detail; received = performance.now(); if(state.preparing&&(!old?.preparing||(!old?.leader&&state.leader)))startedEpoch=null;setupPlayer();sync(); });
window.addEventListener('music:preferences', event => { personal = event.detail.personal; sync(); });
function retry() { failedEpoch = null; autoplayBlocked=false; if (!ready) { emit('youtubeReload'); return; } loadedEpoch = null; sync(); }
window.addEventListener('music:retry', retry);
document.getElementById('retry').onclick = () => { if (failedEpoch !== null || !ready) retry(); else if (source()?.kind === 'video') { autoplayBlocked=false; player.playVideo(); } };
const sizeButton = document.getElementById('size');
sizeButton.onclick = () => emit('youtubeResize', !expanded);
window.addEventListener('music:youtubeExpanded', event => {
  expanded = event.detail === true;
  sizeButton.textContent = expanded ? 'Minimizar' : 'Abrir';
  sizeButton.setAttribute('aria-pressed', String(expanded));
});
document.getElementById('release').onclick = () => emit('youtubeRelease');
document.getElementById('leave').onclick = () => emit('youtubeLeave');
document.addEventListener('keydown', event => { if (event.key === 'Escape') emit('youtubeRelease'); });
setInterval(() => sync(), 500);
const script = document.createElement('script');
script.src = 'https://www.youtube.com/iframe_api';
script.onerror = () => status('Não foi possível carregar a API do YouTube.');
document.head.append(script);
emit('ready');
