import { GameSettings, SettingsManager } from '../core/SettingsManager';
import type { GraphicsQuality } from '../engine/RenderPipeline';

export class SettingsAndTutorialModal {
  private activeKind: 'none' | 'settings' | 'tutorial' = 'none';

  constructor(
    private modalRoot: HTMLElement,
    private getSettings: () => GameSettings,
    private onSettingsChanged: (next: GameSettings) => void,
    private onClosed?: () => void,
    private onExitRaidToHub?: () => void
  ) {}

  public isOpen(): boolean {
    return this.activeKind !== 'none';
  }

  public close(): void {
    if (this.activeKind === 'none') return;
    this.activeKind = 'none';
    this.modalRoot.innerHTML = '';
    this.onClosed?.();
  }

  public openSettings(inActivePlay = false): void {
    this.activeKind = 'settings';
    const s = this.getSettings();
    const qualLabel: Record<GraphicsQuality, string> = {
      low: '流畅 (无后处理/阴影)',
      medium: '均衡 (调色+阴影)',
      high: '极高 (Bloom+调色+全阴影)',
    };

    this.modalRoot.innerHTML = `
      <div id="settings-modal" style="position:fixed; inset:0; background:rgba(6,9,13,0.84); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; pointer-events:auto; z-index:75;">
        <div class="tac-panel" style="width:660px; max-height:88vh; overflow-y:auto; padding:22px; border-top:3px solid var(--tac-accent); display:flex; flex-direction:column; gap:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div class="tac-title" style="font-size:18px; color:var(--tac-accent);">TACTICAL SETTINGS // 系统与操控设置</div>
              <div style="font-size:11px; color:var(--text-secondary);">所有调整实时生效并自动保存至本地配置</div>
            </div>
            <button class="btn-tac" id="btn-set-close" style="padding:5px 12px;">关闭 [Esc]</button>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px;">
            <div class="tac-panel-solid" style="padding:12px; display:flex; flex-direction:column; gap:10px;">
              <div class="tac-title" style="font-size:12px; color:var(--tac-accent);">操控与视角</div>
              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;"><span>鼠标灵敏度</span><strong class="mono-num" id="val-sens">${s.mouseSensitivity.toFixed(2)}</strong></div>
                <input type="range" class="settings-range" id="inp-sens" min="0.3" max="3.0" step="0.05" value="${s.mouseSensitivity}"/>
              </div>
              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;"><span>开镜 (ADS) 灵敏度倍率</span><strong class="mono-num" id="val-ads">${s.adsSensitivityMult.toFixed(2)}x</strong></div>
                <input type="range" class="settings-range" id="inp-ads" min="0.2" max="1.2" step="0.05" value="${s.adsSensitivityMult}"/>
              </div>
              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;"><span>第一人称视场角 (FOV)</span><strong class="mono-num" id="val-fov">${s.fov}°</strong></div>
                <input type="range" class="settings-range" id="inp-fov" min="60" max="100" step="1" value="${s.fov}"/>
              </div>
              <label style="display:flex; align-items:center; gap:8px; font-size:12px; cursor:pointer;">
                <input type="checkbox" id="inp-invert-y" ${s.invertY ? 'checked' : ''}/> 反转鼠标 Y 轴
              </label>
              <label style="display:flex; align-items:center; gap:8px; font-size:12px; cursor:pointer;">
                <input type="checkbox" id="inp-fps" ${s.showFps ? 'checked' : ''}/> 左上角显示实时 FPS 与画质挡位
              </label>
            </div>

            <div class="tac-panel-solid" style="padding:12px; display:flex; flex-direction:column; gap:10px;">
              <div class="tac-title" style="font-size:12px; color:var(--tac-accent);">画面质量与音效</div>
              <div>
                <div style="font-size:12px; margin-bottom:6px;">图形预设：<strong id="val-qual" style="color:var(--tac-amber);">${qualLabel[s.graphicsQuality]}</strong></div>
                <div style="display:flex; gap:6px;">
                  ${(['low', 'medium', 'high'] as GraphicsQuality[])
                    .map(
                      (q) => `<button class="btn-tac ${s.graphicsQuality === q ? 'btn-primary' : ''}" data-set-qual="${q}" style="flex:1; padding:5px 0; font-size:11px;">${q === 'low' ? '流畅' : q === 'medium' ? '均衡' : '极高'}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;"><span>主音量</span><strong class="mono-num" id="val-mvol">${Math.round(s.masterVolume * 100)}%</strong></div>
                <input type="range" class="settings-range" id="inp-mvol" min="0" max="1" step="0.05" value="${s.masterVolume}"/>
              </div>
              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;"><span>枪声与战术音效</span><strong class="mono-num" id="val-svol">${Math.round(s.sfxVolume * 100)}%</strong></div>
                <input type="range" class="settings-range" id="inp-svol" min="0" max="1" step="0.05" value="${s.sfxVolume}"/>
              </div>
            </div>
          </div>

          <div class="tac-panel-solid" style="padding:12px;">
            <div class="tac-title" style="font-size:12px; color:var(--tac-amber); margin-bottom:6px;">核心键位速查表</div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px 12px; font-size:11px; color:var(--text-secondary);">
              <div><span class="keycap">WASD</span> 移动 / <span class="keycap">Shift</span> 冲刺</div>
              <div><span class="keycap">Q / E</span> 左右探头 / <span class="keycap">C</span> 蹲姿</div>
              <div><span class="keycap">左键</span> 开火 / <span class="keycap">右键</span> 机瞄ADS</div>
              <div><span class="keycap">B</span> 切换快慢机 / <span class="keycap">T</span> 绿激光</div>
              <div><span class="keycap">R</span> 换弹 / <span class="keycap">1 2 3</span> 切换武器</div>
              <div><span class="keycap">V / G / X</span> 干员三技能</div>
              <div><span class="keycap">F</span> 开门/搜刮/滑索/拉闸</div>
              <div><span class="keycap">M</span> 战术地图 / <span class="keycap">Tab</span> 背包</div>
              <div><span class="keycap">4-8</span> 止血/急救/手术/镇痛/修甲</div>
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
            <button class="btn-tac" id="btn-set-reset" style="font-size:11px;">恢复默认设置</button>
            <div style="display:flex; gap:8px;">
              ${inActivePlay ? `<button class="btn-tac btn-danger" id="btn-set-abort">返回整备大厅</button>` : ''}
              <button class="btn-tac btn-primary" id="btn-set-done">保存并继续</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const applyPartial = (patch: Partial<GameSettings>) => {
      const merged = SettingsManager.save({ ...this.getSettings(), ...patch });
      this.onSettingsChanged(merged);
    };

    const sensInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-sens');
    sensInp?.addEventListener('input', () => {
      const v = parseFloat(sensInp.value);
      const lbl = this.modalRoot.querySelector('#val-sens');
      if (lbl) lbl.textContent = v.toFixed(2);
      applyPartial({ mouseSensitivity: v });
    });

    const adsInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-ads');
    adsInp?.addEventListener('input', () => {
      const v = parseFloat(adsInp.value);
      const lbl = this.modalRoot.querySelector('#val-ads');
      if (lbl) lbl.textContent = `${v.toFixed(2)}x`;
      applyPartial({ adsSensitivityMult: v });
    });

    const fovInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-fov');
    fovInp?.addEventListener('input', () => {
      const v = parseInt(fovInp.value, 10);
      const lbl = this.modalRoot.querySelector('#val-fov');
      if (lbl) lbl.textContent = `${v}°`;
      applyPartial({ fov: v });
    });

    const invInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-invert-y');
    invInp?.addEventListener('change', () => applyPartial({ invertY: invInp.checked }));

    const fpsInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-fps');
    fpsInp?.addEventListener('change', () => applyPartial({ showFps: fpsInp.checked }));

    const mVolInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-mvol');
    mVolInp?.addEventListener('input', () => {
      const v = parseFloat(mVolInp.value);
      const lbl = this.modalRoot.querySelector('#val-mvol');
      if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      applyPartial({ masterVolume: v });
    });

    const sVolInp = this.modalRoot.querySelector<HTMLInputElement>('#inp-svol');
    sVolInp?.addEventListener('input', () => {
      const v = parseFloat(sVolInp.value);
      const lbl = this.modalRoot.querySelector('#val-svol');
      if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      applyPartial({ sfxVolume: v });
    });

    this.modalRoot.querySelectorAll<HTMLElement>('[data-set-qual]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.setQual as GraphicsQuality;
        applyPartial({ graphicsQuality: q });
        this.openSettings(inActivePlay);
      });
    });

    this.modalRoot.querySelector('#btn-set-reset')?.addEventListener('click', () => {
      const fresh = SettingsManager.reset();
      this.onSettingsChanged(fresh);
      this.openSettings(inActivePlay);
    });

    this.modalRoot.querySelector('#btn-set-abort')?.addEventListener('click', () => {
      this.close();
      this.onExitRaidToHub?.();
    });

    this.modalRoot.querySelector('#btn-set-close')?.addEventListener('click', () => this.close());
    this.modalRoot.querySelector('#btn-set-done')?.addEventListener('click', () => this.close());
  }

  public openTutorial(): void {
    this.activeKind = 'tutorial';
    this.modalRoot.innerHTML = `
      <div id="tutorial-modal" style="position:fixed; inset:0; background:rgba(6,9,13,0.86); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; pointer-events:auto; z-index:75;">
        <div class="tac-panel" style="width:680px; padding:24px; border-top:3px solid var(--tac-accent); display:flex; flex-direction:column; gap:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <div style="font-size:11px; letter-spacing:0.22em; color:var(--tac-accent);">G.T.I. NEW OPERATOR BRIEFING</div>
              <div class="tac-title" style="font-size:20px; color:#fff;">零号大坝 · 搜打撤战术入门指南</div>
            </div>
            <button class="btn-tac" id="btn-tut-close">跳过 [Esc]</button>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="tac-panel-solid" style="padding:12px; border-left:3px solid var(--tac-accent);">
              <div style="font-weight:700; color:var(--tac-accent); margin-bottom:4px;">1. 搜打撤与安全箱保底</div>
              <div style="font-size:11.5px; color:var(--text-secondary); line-height:1.55;">
                在大坝各建筑靠近保险柜/服务器按 <strong>[F]</strong> 逐格破译搜刮。开出高价值金/绯红大红后，立刻放入 <strong>安全箱</strong>（死亡也可保底带出），随后按 <strong>[M]</strong> 查看绿色撤离点停留 8 秒带出全部战利品！
              </div>
            </div>
            <div class="tac-panel-solid" style="padding:12px; border-left:3px solid var(--tac-amber);">
              <div style="font-weight:700; color:var(--tac-amber); margin-bottom:4px;">2. 真实物理弹道 & 甲弹博弈</div>
              <div style="font-size:11.5px; color:var(--text-secondary); line-height:1.55;">
                子弹具有真实初速与重力下坠，远距对枪需微抬准星。高穿甲弹穿透重甲，高肉伤弹可“修脚”击倒重甲。按 <strong>[B]</strong> 切换全自动/单发，<strong>[T]</strong> 开关绿激光。
              </div>
            </div>
            <div class="tac-panel-solid" style="padding:12px; border-left:3px solid #38bdf8;">
              <div style="font-weight:700; color:#38bdf8; margin-bottom:4px;">3. 干员三技能 & 战术AI小队</div>
              <div style="font-size:11.5px; color:var(--text-secondary); line-height:1.55;">
                每位干员拥有 <strong>[V] 终极技能 / [G] 战术道具 / [X] 兵种装置</strong>。敌对干员与首领赛伊德小队会沿道路寻路、找掩体对枪并侧翼包抄，善用烟雾、掩体壁与滑索拉扯！
              </div>
            </div>
            <div class="tac-panel-solid" style="padding:12px; border-left:3px solid var(--tac-crimson);">
              <div style="font-weight:700; color:#fca5a5; margin-bottom:4px;">4. 深度改枪 & 特勤处成长</div>
              <div style="font-size:11.5px; color:var(--text-secondary); line-height:1.55;">
                局外可在 <strong>3D 深度改枪台</strong> 安装瞄具/消音器/弹鼓并进入靶场实测。若对局失利，大厅可免费领取 <strong>制式装备券</strong> 快速重新起装。随时按 <strong>[Esc]</strong> 调整灵敏度与画质。
              </div>
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
            <label style="display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text-secondary); cursor:pointer;">
              <input type="checkbox" id="inp-tut-skip" checked/> 下次进入不再自动弹出（随时可点右上角「指南」重看）
            </label>
            <button class="btn-tac btn-primary" id="btn-tut-ok" style="padding:8px 20px;">了解，开始整备</button>
          </div>
        </div>
      </div>
    `;

    const finish = () => {
      const skip = this.modalRoot.querySelector<HTMLInputElement>('#inp-tut-skip')?.checked ?? true;
      if (skip) {
        const merged = SettingsManager.save({ ...this.getSettings(), tutorialSeen: true });
        this.onSettingsChanged(merged);
      }
      this.close();
    };
    this.modalRoot.querySelector('#btn-tut-close')?.addEventListener('click', finish);
    this.modalRoot.querySelector('#btn-tut-ok')?.addEventListener('click', finish);
  }
}
