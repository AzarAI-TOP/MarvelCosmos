// ============================================================
// 右侧详情面板 (25% 宽度, 玻璃拟态, 滑入滑出)
// ============================================================
import { moviesOfChar, charById, seriesById } from './data.js';

const panel = document.getElementById('panel');
const inner = panel.querySelector('.p-inner');
const closeBtn = document.getElementById('panel-close');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const chip = (label, attrs = '') => `<span class="chip" ${attrs}>${esc(label)}</span>`;

function attachNav(root, onMovieClick, onCharClick) {
  root.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      if (el.dataset.nav === 'movie' && onMovieClick) onMovieClick(el.dataset.id);
      else if (el.dataset.nav === 'char' && onCharClick) onCharClick(el.dataset.id);
    });
  });
}

function heroFallback(heroNode, char) {
  const div = document.createElement('div');
  div.className = 'p-hero-fallback';
  div.textContent = char[0];
  heroNode.innerHTML = '';
  heroNode.appendChild(div);
}

// ---------- 角色详情 ----------
export function openCharacter(c, { onMovieClick }) {
  const movies = moviesOfChar(c.id);
  const img = c.hero || c.img;
  inner.innerHTML = `
    <div class="p-hero">
      ${img ? `<div class="p-hero-bg" style="background-image:url('${esc(img)}')"></div>
               <img class="p-hero-fg" src="${esc(img)}" alt="${esc(c.cn)}" draggable="false">`
            : `<div class="p-hero-fallback">${esc(c.cn[0])}</div>`}
    </div>
    <h2 class="p-name">${esc(c.cn)}</h2>
    <div class="p-sub">${esc(c.en)} · ${esc(c.alias)}</div>
    <div class="p-block">
      <div class="p-row"><span class="p-k">籍贯</span><span class="p-v">${esc(c.origin)}</span></div>
    </div>
    <div class="p-sec">能力</div>
    <div class="p-chips">${c.abilities.map(a => chip(a)).join('')}</div>
    <div class="p-sec">出场电影 (${movies.length})</div>
    <div class="p-chips clickable">${movies.map(m => chip(`${m.cn} · ${m.year}`, `data-nav="movie" data-id="${m.id}"`)).join('')}</div>
  `;
  const heroImg = inner.querySelector('.p-hero-fg');
  if (heroImg) heroImg.onerror = () => heroFallback(inner.querySelector('.p-hero'), c.cn);
  attachNav(inner, onMovieClick, null);
  panel.classList.add('open');
}

// ---------- 电影详情 ----------
export function openMovie(m, { onCharClick }) {
  const s = seriesById[m.series];
  const chars = m.chars.map(id => charById[id]).filter(Boolean);
  const bili = `https://search.bilibili.com/all?keyword=${encodeURIComponent(m.cn + ' 原声')}`;
  inner.innerHTML = `
    <div class="p-hero p-movie-hero" style="--sc:${s.color}">
      <img class="p-cover" src="assets/covers/${m.id}.jpg" alt="" draggable="false">
      <div class="p-movie-title">${esc(m.cn)}</div>
      <div class="p-movie-en">${esc(m.en)}</div>
    </div>
    <div class="p-sub">${m.year} 年 · ${esc(s.name)}系列 · MCU 第 ${m.phase} 阶段</div>
    <div class="p-sec">简介</div>
    <p class="p-synopsis">${esc(m.synopsis)}</p>
    <a class="p-bili" href="${bili}" target="_blank" rel="noopener">▶ 在哔哩哔哩搜索原声版</a>
    <div class="p-sec">主要角色 (${chars.length})</div>
    <div class="p-chips clickable">${chars.map(c => chip(c.cn, `data-nav="char" data-id="${c.id}"`)).join('')}</div>
  `;
  // 封面加载失败 -> 移除图片, 露出系列色渐变底 (CSP 下用属性监听, 不用内联 onerror)
  const cover = inner.querySelector('.p-cover');
  if (cover) cover.onerror = () => cover.remove();
  attachNav(inner, null, onCharClick);
  panel.classList.add('open');
}

export function closePanel() {
  panel.classList.remove('open');
}

closeBtn.addEventListener('click', () => {
  window.dispatchEvent(new CustomEvent('mc:reset'));
});
