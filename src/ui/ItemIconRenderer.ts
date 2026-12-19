import { OperatorId } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';

const TIER_COLORS: Record<number, { primary: string; glow: string; dark: string }> = {
  1: { primary: '#94a3b8', glow: 'rgba(148,163,184,0.28)', dark: '#334155' },
  2: { primary: '#4ade80', glow: 'rgba(74,222,128,0.32)', dark: '#14532d' },
  3: { primary: '#38bdf8', glow: 'rgba(56,189,248,0.35)', dark: '#0c4a6e' },
  4: { primary: '#14b8a6', glow: 'rgba(20,184,166,0.40)', dark: '#115e59' },
  5: { primary: '#f59e0b', glow: 'rgba(245,158,11,0.48)', dark: '#78350f' },
  6: { primary: '#ef4444', glow: 'rgba(239,68,68,0.58)', dark: '#7f1d1d' },
};

export function renderSkillSvg(opId: OperatorId, slot: 'ult' | 'tac' | 'gadget'): string {
  const accent =
    opId === 'direwolf' ? '#ef4444' : opId === 'stinger' ? '#10e8a8' : opId === 'luna' ? '#38bdf8' : '#f59e0b';

  if (opId === 'direwolf') {
    if (slot === 'ult') {
      return `<svg viewBox="0 0 48 48" width="24" height="24"><path d="M12 36L18 14l6-4 6 4 6 22-8-6H20z" fill="none" stroke="${accent}" stroke-width="2.6"/><path d="M17 22h14M24 10v24" stroke="#e2e8f0" stroke-width="2"/><circle cx="24" cy="22" r="4" fill="${accent}"/></svg>`;
    }
    if (slot === 'tac') {
      return `<svg viewBox="0 0 48 48" width="24" height="24"><rect x="8" y="18" width="26" height="12" rx="3" fill="#334155" stroke="${accent}" stroke-width="2"/><circle cx="38" cy="18" r="4" fill="${accent}"/><circle cx="38" cy="24" r="4" fill="${accent}"/><circle cx="38" cy="30" r="4" fill="${accent}"/></svg>`;
    }
    return `<svg viewBox="0 0 48 48" width="24" height="24"><ellipse cx="24" cy="26" rx="10" ry="12" fill="#475569" stroke="${accent}" stroke-width="2.2"/><rect x="20" y="9" width="8" height="6" fill="#cbd5e1"/><path d="M14 26h20M24 14v24" stroke="#1e293b" stroke-width="2"/><circle cx="31" cy="11" r="3" fill="none" stroke="${accent}" stroke-width="2"/></svg>`;
  }

  if (opId === 'stinger') {
    if (slot === 'ult') {
      return `<svg viewBox="0 0 48 48" width="24" height="24"><path d="M10 26h18l8-8 4 4-8 8v8h-6v-6H10z" fill="#1e293b" stroke="${accent}" stroke-width="2"/><rect x="14" y="21" width="10" height="4" fill="${accent}"/><path d="M36 10v8M32 14h8" stroke="${accent}" stroke-width="2.5"/></svg>`;
    }
    if (slot === 'tac') {
      return `<svg viewBox="0 0 48 48" width="24" height="24"><circle cx="19" cy="28" r="9" fill="rgba(16,232,168,0.28)" stroke="${accent}" stroke-width="2"/><circle cx="29" cy="24" r="10" fill="rgba(16,232,168,0.28)" stroke="${accent}" stroke-width="2"/><circle cx="23" cy="18" r="8" fill="rgba(16,232,168,0.28)" stroke="#e2e8f0" stroke-width="1.6"/></svg>`;
    }
    return `<svg viewBox="0 0 48 48" width="24" height="24"><rect x="13" y="22" width="22" height="14" rx="3" fill="#1e293b" stroke="${accent}" stroke-width="2"/><path d="M24 10v10M19 15h10" stroke="${accent}" stroke-width="3"/><circle cx="24" cy="29" r="3.5" fill="${accent}"/></svg>`;
  }

  if (opId === 'luna') {
    if (slot === 'ult') {
      return `<svg viewBox="0 0 48 48" width="24" height="24"><path d="M16 8c12 8 12 24 0 32" fill="none" stroke="#e2e8f0" stroke-width="2.6"/><line x1="16" y1="8" x2="16" y2="40" stroke="${accent}" stroke-width="1.4"/><line x1="8" y1="24" x2="39" y2="24" stroke="${accent}" stroke-width="2.6"/><polygon points="41,24 33,19 33,29" fill="${accent}"/><circle cx="35" cy="24" r="8" fill="none" stroke="${accent}" stroke-width="1.4" stroke-dasharray="3 3"/></svg>`;
    }
    if (slot === 'tac') {
      return `<svg viewBox="0 0 48 48" width="24" height="24"><polygon points="27,6 15,24 23,24 19,42 35,21 26,21" fill="${accent}" stroke="#e2e8f0" stroke-width="1.4"/></svg>`;
    }
    return `<svg viewBox="0 0 48 48" width="24" height="24"><polygon points="24,10 35,34 13,34" fill="#1e293b" stroke="${accent}" stroke-width="2"/><circle cx="24" cy="24" r="4" fill="${accent}"/><path d="M10 16a18 18 0 0 1 28 0" fill="none" stroke="${accent}" stroke-width="2"/></svg>`;
  }

  // Shepherd
  if (slot === 'ult') {
    return `<svg viewBox="0 0 48 48" width="24" height="24"><rect x="16" y="18" width="16" height="10" rx="3" fill="#334155" stroke="${accent}" stroke-width="2"/><line x1="8" y1="14" x2="18" y2="14" stroke="#e2e8f0" stroke-width="2.4"/><line x1="30" y1="14" x2="40" y2="14" stroke="#e2e8f0" stroke-width="2.4"/><path d="M14 34c6 4 14 4 20 0M10 38c8 5 20 5 28 0" fill="none" stroke="${accent}" stroke-width="2"/></svg>`;
  }
  if (slot === 'tac') {
    return `<svg viewBox="0 0 48 48" width="24" height="24"><path d="M10 30c0-8 28-8 28 0v6H10z" fill="#334155" stroke="${accent}" stroke-width="2"/><line x1="16" y1="22" x2="12" y2="10" stroke="#ef4444" stroke-width="2"/><line x1="32" y1="22" x2="36" y2="10" stroke="#ef4444" stroke-width="2"/><circle cx="24" cy="29" r="3" fill="#ef4444"/></svg>`;
  }
  // Deployable Ballistic Shield Wall
  return `<svg viewBox="0 0 48 48" width="24" height="24"><path d="M10 12h28l-2 26H12z" fill="#334155" stroke="${accent}" stroke-width="2.4"/><rect x="16" y="16" width="16" height="7" rx="1" fill="#38bdf8" fill-opacity="0.55" stroke="#e2e8f0" stroke-width="1.3"/><line x1="12" y1="30" x2="36" y2="30" stroke="${accent}" stroke-width="2"/></svg>`;
}

export function renderItemSvg(tplId: string, tierOverride?: number): string {
  const tpl = ITEM_TEMPLATES[tplId];
  const tier = tierOverride ?? tpl?.tier ?? 1;
  const col = TIER_COLORS[tier] || TIER_COLORS[1];

  // TIER 6 CRIMSON RELICS ("大红")
  if (tplId === 'relic_heart_of_africa') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><defs><radialGradient id="g_hoa" cx="50%" cy="45%" r="50%"><stop offset="0%" stop-color="#ff9aa8"/><stop offset="50%" stop-color="#ef4444"/><stop offset="100%" stop-color="#7f1d1d"/></radialGradient></defs><polygon points="40,10 64,28 54,66 26,66 16,28" fill="url(#g_hoa)" stroke="#fcd34d" stroke-width="2.5"/><polygon points="40,10 52,28 40,66 28,28" fill="rgba(255,255,255,0.22)"/><line x1="16" y1="28" x2="64" y2="28" stroke="#fde68a" stroke-width="1.8"/><circle cx="33" cy="23" r="2.8" fill="#fff"/></svg>`;
  }
  if (tplId === 'relic_mandel_brick') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><polygon points="40,10 66,24 66,56 40,70 14,56 14,24" fill="#1e293b" stroke="#f59e0b" stroke-width="2.2"/><polygon points="40,10 66,24 40,38 14,24" fill="#334155"/><polygon points="40,22 52,29 52,51 40,58 28,51 28,29" fill="#0dd39e" fill-opacity="0.35" stroke="#0dd39e" stroke-width="2"/><line x1="40" y1="38" x2="40" y2="70" stroke="#f59e0b" stroke-width="1.6"/></svg>`;
  }
  if (tplId === 'relic_gold_tank') {
    return `<svg viewBox="0 0 120 76" class="item-svg"><rect x="16" y="38" width="76" height="18" rx="6" fill="#d97706" stroke="#fde68a" stroke-width="2"/><rect x="12" y="50" width="84" height="12" rx="6" fill="#92400e" stroke="#fcd34d" stroke-width="1.8"/><circle cx="24" cy="56" r="4" fill="#fde68a"/><circle cx="42" cy="56" r="4" fill="#fde68a"/><circle cx="60" cy="56" r="4" fill="#fde68a"/><circle cx="78" cy="56" r="4" fill="#fde68a"/><path d="M32 38l8-14h26l8 14z" fill="#f59e0b" stroke="#fef3c7" stroke-width="2"/><rect x="70" y="27" width="40" height="5" rx="2" fill="#fcd34d"/></svg>`;
  }
  if (tplId === 'relic_quantum_core') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="20" y="14" width="40" height="52" rx="6" fill="#1e293b" stroke="#ef4444" stroke-width="2.4"/><circle cx="40" cy="40" r="14" fill="rgba(239,68,68,0.28)" stroke="#fca5a5" stroke-width="2"/><circle cx="40" cy="40" r="6" fill="#ef4444"/><line x1="20" y1="24" x2="60" y2="24" stroke="#f59e0b" stroke-width="2"/><line x1="20" y1="56" x2="60" y2="56" stroke="#f59e0b" stroke-width="2"/></svg>`;
  }
  if (tplId === 'relic_portable_radar') {
    return `<svg viewBox="0 0 110 76" class="item-svg"><rect x="14" y="42" width="82" height="22" rx="3" fill="#334155" stroke="#ef4444" stroke-width="2"/><path d="M28 42C28 20 82 20 82 42" fill="#1e293b" stroke="#fca5a5" stroke-width="2.4"/><line x1="55" y1="42" x2="55" y2="15" stroke="#f59e0b" stroke-width="2.5"/><circle cx="55" cy="14" r="4" fill="#ef4444"/></svg>`;
  }

  // SPECIFIC HIGH-VALUE LOOT
  if (tplId === 'loot_rolex') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="31" y="10" width="18" height="60" rx="3" fill="#b45309" stroke="#fde68a" stroke-width="1.6"/><circle cx="40" cy="40" r="18" fill="#1e293b" stroke="#fbbf24" stroke-width="3.2"/><polyline points="40,28 40,40 49,44" fill="none" stroke="#fde68a" stroke-width="2.4" stroke-linecap="round"/><circle cx="40" cy="40" r="2.5" fill="#fbbf24"/></svg>`;
  }
  if (tplId === 'loot_gpu') {
    return `<svg viewBox="0 0 120 70" class="item-svg"><rect x="14" y="18" width="92" height="36" rx="4" fill="#1e293b" stroke="#f59e0b" stroke-width="2.2"/><circle cx="42" cy="36" r="12" fill="#0f172a" stroke="#fbbf24" stroke-width="2"/><circle cx="78" cy="36" r="12" fill="#0f172a" stroke="#fbbf24" stroke-width="2"/><circle cx="42" cy="36" r="3" fill="#f59e0b"/><circle cx="78" cy="36" r="3" fill="#f59e0b"/><rect x="24" y="54" width="44" height="5" fill="#d97706"/></svg>`;
  }
  if (tplId === 'loot_gold_bar') {
    return `<svg viewBox="0 0 70 90" class="item-svg"><polygon points="20,16 50,16 58,74 12,74" fill="#f59e0b" stroke="#fef3c7" stroke-width="2.2"/><polygon points="24,22 46,22 50,66 20,66" fill="#fbbf24"/><text x="35" y="49" text-anchor="middle" fill="#78350f" font-size="11" font-weight="800">999.9</text></svg>`;
  }
  if (tplId === 'loot_saeed_knife') {
    return `<svg viewBox="0 0 110 70" class="item-svg"><path d="M16 42L44 38C64 36 82 28 96 14C88 34 72 48 44 50L16 50z" fill="#fbbf24" stroke="#fef3c7" stroke-width="2"/><rect x="12" y="36" width="22" height="16" rx="3" fill="#7f1d1d" stroke="#f59e0b" stroke-width="2"/></svg>`;
  }
  if (tplId === 'loot_drone_fc' || tplId === 'loot_cpu' || tplId === 'loot_ssd') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="18" y="18" width="44" height="44" rx="4" fill="#134e4a" stroke="${col.primary}" stroke-width="2.4"/><rect x="28" y="28" width="24" height="24" fill="#0f172a" stroke="#e2e8f0" stroke-width="1.6"/><path d="M12 30h6M12 40h6M12 50h6M62 30h6M62 40h6M62 50h6M30 12v6M40 12v6M50 12v6M30 62v6M40 62v6M50 62v6" stroke="#f59e0b" stroke-width="2"/></svg>`;
  }

  // WEAPONS
  if (tpl?.category === 'weapon') {
    const wId = tpl.weaponId || 'm4a1';
    if (wId === 'g18') {
      return `<svg viewBox="0 0 110 70" class="item-svg"><rect x="22" y="18" width="62" height="14" rx="2" fill="#334155" stroke="${col.primary}" stroke-width="2"/><polygon points="24,32 42,32 36,58 18,58" fill="#1e293b" stroke="#94a3b8" stroke-width="1.8"/><rect x="22" y="55" width="16" height="8" fill="#0f172a" stroke="${col.primary}" stroke-width="1.4"/></svg>`;
    }
    if (wId === 'vector') {
      return `<svg viewBox="0 0 130 76" class="item-svg"><rect x="12" y="24" width="26" height="12" fill="#1e293b" stroke="#94a3b8" stroke-width="1.6"/><rect x="38" y="20" width="56" height="20" rx="2" fill="#334155" stroke="${col.primary}" stroke-width="2"/><polygon points="62,40 78,40 68,66 56,66" fill="#0f172a" stroke="${col.primary}" stroke-width="1.6"/><rect x="94" y="25" width="22" height="6" fill="#64748b"/></svg>`;
    }
    if (wId === 'awm' || wId === 'svd') {
      const bodyCol = wId === 'awm' ? '#365314' : '#57534e';
      return `<svg viewBox="0 0 160 70" class="item-svg"><polygon points="8,32 44,28 44,44 10,48" fill="${bodyCol}" stroke="#94a3b8" stroke-width="1.6"/><rect x="44" y="26" width="52" height="14" fill="${bodyCol}" stroke="${col.primary}" stroke-width="2"/><rect x="96" y="28" width="56" height="5" fill="#64748b"/><rect x="52" y="13" width="40" height="9" rx="2" fill="#0f172a" stroke="#e2e8f0" stroke-width="1.5"/><rect x="64" y="40" width="14" height="16" fill="#1e293b"/></svg>`;
    }
    if (wId === 'akm' || wId === 'asval') {
      const furn = wId === 'akm' ? '#9a5b2c' : '#1e293b';
      const barrelW = wId === 'asval' ? 52 : 44;
      const barrelH = wId === 'asval' ? 12 : 6;
      return `<svg viewBox="0 0 140 70" class="item-svg"><polygon points="10,28 38,26 38,40 12,44" fill="${furn}" stroke="#cbd5e1" stroke-width="1.4"/><rect x="38" y="24" width="50" height="15" fill="#27303b" stroke="${col.primary}" stroke-width="2"/><rect x="88" y="${wId === 'asval' ? 23 : 27}" width="${barrelW}" height="${barrelH}" rx="2" fill="#475569"/><path d="M62 39l6 21h12l-6-21z" fill="#1e293b" stroke="${col.primary}" stroke-width="1.6"/></svg>`;
    }
    // M4A1 / SCAR-H / S12K
    const recCol = wId === 'scarh' ? '#a18862' : '#2c3540';
    return `<svg viewBox="0 0 140 70" class="item-svg"><rect x="10" y="25" width="28" height="16" rx="2" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/><rect x="38" y="23" width="56" height="15" rx="2" fill="${recCol}" stroke="${col.primary}" stroke-width="2"/><rect x="94" y="27" width="38" height="5" fill="#64748b"/><rect x="66" y="38" width="14" height="22" rx="1" fill="#0f172a" stroke="${col.primary}" stroke-width="1.5"/><rect x="52" y="15" width="20" height="7" fill="#0f172a" stroke="#e2e8f0" stroke-width="1.3"/></svg>`;
  }

  // HELMETS
  if (tpl?.category === 'helmet') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><path d="M16 44C16 24 28 14 42 14C56 14 64 26 64 42L56 54H20z" fill="#29323d" stroke="${col.primary}" stroke-width="2.6"/><rect x="44" y="26" width="20" height="11" rx="2" fill="#0f172a" stroke="#38bdf8" stroke-width="1.6"/><path d="M22 44h24v12H26z" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/></svg>`;
  }

  // ARMOR
  if (tpl?.category === 'armor') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><path d="M22 14h10l4 8h8l4-8h10l6 14v36H16V28z" fill="#252d36" stroke="${col.primary}" stroke-width="2.6"/><rect x="25" y="28" width="30" height="26" rx="2" fill="#182028" stroke="${col.primary}" stroke-width="1.6"/><rect x="27" y="42" width="8" height="12" fill="#334155"/><rect x="36" y="42" width="8" height="12" fill="#334155"/><rect x="45" y="42" width="8" height="12" fill="#334155"/></svg>`;
  }

  // RIGS & BACKPACKS
  if (tpl?.category === 'rig' || tpl?.category === 'backpack') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="20" y="16" width="40" height="48" rx="6" fill="#28312b" stroke="${col.primary}" stroke-width="2.4"/><rect x="26" y="24" width="28" height="14" rx="2" fill="#1c241f" stroke="#94a3b8" stroke-width="1.4"/><rect x="26" y="44" width="28" height="14" rx="2" fill="#1c241f" stroke="#94a3b8" stroke-width="1.4"/></svg>`;
  }

  // AMMO
  if (tpl?.category === 'ammo') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><g transform="translate(18,16)"><rect x="2" y="18" width="10" height="32" fill="#d97706" stroke="#fde68a" stroke-width="1.2"/><polygon points="2,18 7,4 12,18" fill="${col.primary}"/><rect x="17" y="18" width="10" height="32" fill="#d97706" stroke="#fde68a" stroke-width="1.2"/><polygon points="17,18 22,4 27,18" fill="${col.primary}"/><rect x="32" y="18" width="10" height="32" fill="#d97706" stroke="#fde68a" stroke-width="1.2"/><polygon points="32,18 37,4 42,18" fill="${col.primary}"/></g></svg>`;
  }

  // MEDICAL & REPAIR
  if (tpl?.category === 'medical' || tpl?.category === 'repair') {
    if (tpl.medType === 'painkiller') {
      return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="33" y="16" width="14" height="42" rx="3" fill="#0f766e" stroke="#2dd4bf" stroke-width="2.2"/><rect x="37" y="58" width="6" height="10" fill="#cbd5e1"/><rect x="36" y="24" width="8" height="22" fill="#5eead4"/></svg>`;
    }
    if (tpl.medType === 'armor_repair') {
      return `<svg viewBox="0 0 100 70" class="item-svg"><polygon points="26,12 74,12 82,26 82,58 18,58 18,26" fill="#272e38" stroke="#14b8a6" stroke-width="2.4"/><path d="M38 35l10 10 16-18" fill="none" stroke="#0dd39e" stroke-width="3.6" stroke-linecap="round"/></svg>`;
    }
    return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="16" y="18" width="48" height="44" rx="5" fill="#1e293b" stroke="${col.primary}" stroke-width="2.4"/><rect x="35" y="26" width="10" height="28" rx="1" fill="#ef4444"/><rect x="26" y="35" width="28" height="10" rx="1" fill="#ef4444"/></svg>`;
  }

  // KEYCARDS & DOGTAGS
  if (tpl?.category === 'keycard') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><rect x="14" y="24" width="52" height="34" rx="4" fill="${col.dark}" stroke="${col.primary}" stroke-width="2.4"/><rect x="22" y="34" width="12" height="10" rx="2" fill="#fbbf24"/><line x1="40" y1="36" x2="58" y2="36" stroke="#e2e8f0" stroke-width="2"/><line x1="40" y1="44" x2="54" y2="44" stroke="#94a3b8" stroke-width="2"/></svg>`;
  }
  if (tpl?.category === 'dogtag') {
    return `<svg viewBox="0 0 80 80" class="item-svg"><path d="M28 14c0-6 24-6 24 0v12" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="3 2"/><rect x="24" y="26" width="32" height="40" rx="6" fill="#334155" stroke="#14b8a6" stroke-width="2.4"/><line x1="30" y1="40" x2="50" y2="40" stroke="#e2e8f0" stroke-width="2"/><line x1="30" y1="48" x2="46" y2="48" stroke="#94a3b8" stroke-width="2"/></svg>`;
  }

  // GENERIC MATERIALS / LOOT
  return `<svg viewBox="0 0 80 80" class="item-svg"><polygon points="40,14 64,26 64,54 40,66 16,54 16,26" fill="${col.dark}" stroke="${col.primary}" stroke-width="2.2"/><circle cx="40" cy="40" r="10" fill="none" stroke="#e2e8f0" stroke-width="2"/><circle cx="40" cy="40" r="3" fill="${col.primary}"/></svg>`;
}

export function renderModSvg(modId: string, slot: 'optic' | 'muzzle' | 'foregrip' | 'magazine' | 'tactical', tier = 1): string {
  const col = TIER_COLORS[tier] || TIER_COLORS[1];

  if (slot === 'optic') {
    if (modId === 'optic_sniper6x') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="14" y="16" width="46" height="12" rx="3" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><polygon points="60,13 72,11 72,33 60,31" fill="#334155" stroke="${col.primary}" stroke-width="1.8"/><rect x="33" y="10" width="8" height="6" fill="#94a3b8"/><rect x="24" y="28" width="24" height="8" rx="1" fill="#0f172a" stroke="#64748b" stroke-width="1.4"/><circle cx="66" cy="22" r="3.5" fill="#38bdf8" fill-opacity="0.7"/></svg>`;
    }
    if (modId === 'optic_acog4x') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><path d="M16 17h36l10-3v20l-10-3H16z" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><line x1="26" y1="13" x2="46" y2="13" stroke="#10e8a8" stroke-width="2.6" stroke-linecap="round"/><rect x="26" y="31" width="24" height="7" fill="#0f172a" stroke="#64748b" stroke-width="1.4"/></svg>`;
    }
    if (modId === 'optic_holo') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="20" y="10" width="40" height="24" rx="4" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><rect x="27" y="15" width="26" height="14" rx="2" fill="#0f172a" stroke="#94a3b8" stroke-width="1.2"/><circle cx="40" cy="22" r="4.5" fill="none" stroke="#ef4444" stroke-width="1.5"/><circle cx="40" cy="22" r="1.3" fill="#ef4444"/><rect x="24" y="34" width="32" height="6" fill="#334155"/></svg>`;
    }
    if (modId === 'optic_reddot') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><path d="M24 30V18a16 12 0 0 1 32 0v12" fill="rgba(56,189,248,0.12)" stroke="${col.primary}" stroke-width="2.4"/><rect x="20" y="30" width="40" height="8" rx="2" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/><circle cx="40" cy="21" r="2.6" fill="#ef4444"/></svg>`;
    }
    return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="16" y="30" width="48" height="7" rx="1" fill="#334155" stroke="${col.primary}" stroke-width="1.8"/><rect x="22" y="16" width="6" height="14" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/><rect x="52" y="16" width="6" height="14" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/><line x1="40" y1="18" x2="40" y2="30" stroke="#10e8a8" stroke-width="2.4"/></svg>`;
  }

  if (slot === 'muzzle') {
    if (modId === 'muzzle_suppressor' || modId === 'muzzle_heavy_suppressor') {
      const bodyFill = modId === 'muzzle_heavy_suppressor' ? '#6b5e49' : '#262f3b';
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="10" y="20" width="12" height="8" fill="#475569"/><rect x="22" y="15" width="48" height="18" rx="4" fill="${bodyFill}" stroke="${col.primary}" stroke-width="2"/><line x1="34" y1="16" x2="34" y2="32" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/><line x1="46" y1="16" x2="46" y2="32" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/><line x1="58" y1="16" x2="58" y2="32" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/></svg>`;
    }
    if (modId === 'muzzle_brake') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="16" y="19" width="12" height="10" fill="#475569"/><rect x="28" y="14" width="38" height="20" rx="2" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><rect x="35" y="18" width="6" height="12" fill="#0b0f14"/><rect x="46" y="18" width="6" height="12" fill="#0b0f14"/><rect x="57" y="18" width="5" height="12" fill="#0b0f14"/></svg>`;
    }
    return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="20" y="19" width="38" height="10" rx="2" fill="#334155" stroke="${col.primary}" stroke-width="1.8"/><line x1="48" y1="19" x2="48" y2="29" stroke="#94a3b8" stroke-width="1.5"/><line x1="53" y1="19" x2="53" y2="29" stroke="#94a3b8" stroke-width="1.5"/></svg>`;
  }

  if (slot === 'foregrip') {
    if (modId === 'grip_angled') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="14" y="12" width="52" height="7" fill="#334155" stroke="#94a3b8" stroke-width="1.3"/><polygon points="20,19 60,19 52,36 30,36" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><line x1="30" y1="24" x2="48" y2="24" stroke="#64748b" stroke-width="1.5"/></svg>`;
    }
    if (modId === 'grip_rk2' || modId === 'grip_vertical') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="20" y="9" width="40" height="7" fill="#334155" stroke="#94a3b8" stroke-width="1.3"/><rect x="33" y="16" width="14" height="25" rx="3" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><line x1="35" y1="23" x2="45" y2="23" stroke="${col.primary}" stroke-width="1.5"/><line x1="35" y1="29" x2="45" y2="29" stroke="${col.primary}" stroke-width="1.5"/><line x1="35" y1="35" x2="45" y2="35" stroke="${col.primary}" stroke-width="1.5"/></svg>`;
    }
    return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="16" y="20" width="48" height="8" rx="1" fill="#334155" stroke="${col.primary}" stroke-width="1.6" stroke-dasharray="4 3"/></svg>`;
  }

  if (slot === 'magazine') {
    if (modId === 'mag_drum60') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="34" y="5" width="12" height="12" fill="#334155" stroke="#94a3b8" stroke-width="1.4"/><circle cx="40" cy="29" r="15" fill="#1e293b" stroke="${col.primary}" stroke-width="2.2"/><circle cx="40" cy="29" r="7" fill="#0f172a" stroke="${col.primary}" stroke-width="1.4"/><circle cx="40" cy="29" r="2.2" fill="${col.primary}"/></svg>`;
    }
    if (modId === 'mag_ext45') {
      return `<svg viewBox="0 0 80 48" class="item-svg"><path d="M31 6h16l4 35-14 3-6-38z" fill="#1e293b" stroke="${col.primary}" stroke-width="2.2"/><line x1="33" y1="16" x2="46" y2="14" stroke="#94a3b8" stroke-width="1.5"/><line x1="35" y1="26" x2="48" y2="24" stroke="#94a3b8" stroke-width="1.5"/><line x1="36" y1="35" x2="49" y2="33" stroke="${col.primary}" stroke-width="1.5"/></svg>`;
    }
    return `<svg viewBox="0 0 80 48" class="item-svg"><path d="M32 10h16l3 28-14 2-5-30z" fill="#1e293b" stroke="${col.primary}" stroke-width="2"/><line x1="34" y1="20" x2="47" y2="19" stroke="#64748b" stroke-width="1.4"/><line x1="35" y1="29" x2="48" y2="28" stroke="#64748b" stroke-width="1.4"/></svg>`;
  }

  // Tactical rail (PEQ-15 laser)
  if (modId === 'tac_laser_green') {
    return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="14" y="14" width="38" height="20" rx="3" fill="#463f32" stroke="${col.primary}" stroke-width="2"/><circle cx="52" cy="21" r="3" fill="#10ff88"/><line x1="55" y1="21" x2="74" y2="21" stroke="#10ff88" stroke-width="2.2" stroke-dasharray="4 2"/><rect x="22" y="18" width="12" height="6" rx="1" fill="#1e293b"/></svg>`;
  }
  return `<svg viewBox="0 0 80 48" class="item-svg"><rect x="16" y="20" width="48" height="8" rx="1" fill="#334155" stroke="${col.primary}" stroke-width="1.6" stroke-dasharray="4 3"/></svg>`;
}
