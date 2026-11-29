import {api, API, bridge, cfg, D, online, transport, safeFetch, loadWeather} from './main.js';

const panel = document.createElement('iframe');
panel.title = 'Desk Hub Alpha';
panel.id = 'desk-hub-alpha';
panel.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:500;background:#050609';

window.DeskHubAlpha = {
  request: api,
  asset: path => API + path, fetchPublic: safeFetch, loadWeather,
  snapshot: () => ({state:D.state, push:D.push, config:cfg, weather:D.weather, online, transport:transport()}),
  brightness: value => { if (bridge?.setBrightness) bridge.setBrightness(value); },
  // Fundos de vídeo da tela de repouso são tocados pelo app, fora do WebView (WallpaperLayer.kt)
  wallpapers: () => { try { return bridge?.wallpapers ? JSON.parse(bridge.wallpapers()) : []; } catch { return []; } },
  showWallpaper: (name, clock) => { if (bridge?.showWallpaper) bridge.showWallpaper(name, clock === true, -new Date().getTimezoneOffset()); else window.DeskHubAlpha.wallpaperClosed('indisponivel'); },
  hideWallpaper: () => { if (bridge?.hideWallpaper) bridge.hideWallpaper(); },
  wallpaperClosed: reason => { try { panel.contentWindow.__alphaWallpaperClosed?.(String(reason)); } catch { /* painel ainda carregando */ } },
  original: () => {
    panel.hidden = true;
    const button = document.createElement('button');
    button.id = 'return-desk-hub';
    button.textContent = 'Voltar à Alpha';
    button.style.cssText = 'position:fixed;right:6px;bottom:6px;z-index:501;background:#304969;color:white;padding:8px;border:1px solid #7599c7;border-radius:6px;';
    button.onclick = () => { button.remove(); panel.hidden = false; };
    document.body.append(button);
  }
};
panel.src = './alpha/index.html';
document.body.append(panel);
