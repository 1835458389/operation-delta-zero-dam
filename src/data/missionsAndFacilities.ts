export interface MissionDef {
  id: string;
  officer: string;
  title: string;
  description: string;
  objectiveType: 'extractions' | 'kills' | 'operatorKills' | 'bossKills' | 'redItemsExtracted' | 'turnInItem';
  targetCount: number;
  turnInTplId?: string;
  rewardTekniq: number;
  rewardXp: number;
  rewardItems?: { tplId: string; count: number }[];
  rewardSafeBoxSize?: { width: number; height: number };
}

export interface FacilityDef {
  id: 'medicalBay' | 'workshop' | 'stashExp' | 'commandCenter';
  name: string;
  subtitle: string;
  maxLevel: number;
  levels: {
    level: number;
    costTekniq: number;
    requiredMaterials: { tplId: string; count: number }[];
    effectText: string;
  }[];
}

export interface CraftRecipeDef {
  id: string;
  outputTplId: string;
  outputCount: number;
  requiredWorkshopLevel: number;
  costTekniq: number;
  materials: { tplId: string; count: number }[];
  description: string;
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'mis_first_extract',
    officer: 'G.T.I. 后勤官',
    title: '破冰行动：生还大坝',
    description: '熟悉零号大坝地形并完成1次成功撤离（任何撤离点均可）。',
    objectiveType: 'extractions',
    targetCount: 1,
    rewardTekniq: 150000,
    rewardXp: 400,
    rewardItems: [
      { tplId: 'ammo_556_m855a1', count: 60 },
      { tplId: 'med_surgical', count: 1 },
    ],
  },
  {
    id: 'mis_safebox_2x3',
    officer: '情报主管',
    title: '特勤扩容 I：清理外围武装',
    description: '在零号大坝战区累计淘汰5名敌方目标（卫队或干员均可）。奖励2x3高级安全箱！',
    objectiveType: 'kills',
    targetCount: 5,
    rewardTekniq: 220000,
    rewardXp: 650,
    rewardSafeBoxSize: { width: 3, height: 2 },
  },
  {
    id: 'mis_electronics_turnin',
    officer: '军需处长',
    title: '情报截取：提交加密电台',
    description: '从战区带出并向军需处交付1台【阿萨拉加密军用跳频电台】，换取总裁室钥匙卡。',
    objectiveType: 'turnInItem',
    targetCount: 1,
    turnInTplId: 'loot_radio',
    rewardTekniq: 260000,
    rewardXp: 800,
    rewardItems: [{ tplId: 'key_admin_ceo', count: 1 }],
  },
  {
    id: 'mis_operator_hunt',
    officer: '战术教官',
    title: '猎杀时刻：清剿敌对干员',
    description: '在零号大坝淘汰2名敌对特战干员小队成员。',
    objectiveType: 'operatorKills',
    targetCount: 2,
    rewardTekniq: 380000,
    rewardXp: 1100,
    rewardItems: [
      { tplId: 'armor_t5', count: 1 },
      { tplId: 'ammo_556_m995', count: 60 },
    ],
  },
  {
    id: 'mis_boss_saeed',
    officer: '指挥部最高指令',
    title: '斩首行动：终结赛伊德',
    description: '攻入行政楼击倒首领Boss“赛伊德”。解锁终极3x3绝密安全箱权限！',
    objectiveType: 'bossKills',
    targetCount: 1,
    rewardTekniq: 600000,
    rewardXp: 1800,
    rewardSafeBoxSize: { width: 3, height: 3 },
  },
  {
    id: 'mis_red_relic',
    officer: '收藏家协会',
    title: '传世大红：带出6级绯红秘宝',
    description: '成功从零号大坝带出任意1件6级红色绝密藏品（如非洲之心、曼德尔砖或量子超算核）。',
    objectiveType: 'redItemsExtracted',
    targetCount: 1,
    rewardTekniq: 880000,
    rewardXp: 2400,
    rewardItems: [{ tplId: 'wpn_awm', count: 1 }],
  },
];

export const FACILITIES: FacilityDef[] = [
  {
    id: 'medicalBay',
    name: '特勤医疗中心',
    subtitle: '战后自动恢复与医疗品补给折扣',
    maxLevel: 3,
    levels: [
      {
        level: 2,
        costTekniq: 95000,
        requiredMaterials: [
          { tplId: 'loot_saline', count: 1 },
          { tplId: 'loot_tape', count: 1 },
        ],
        effectText: '局内所有医疗包/手术包使用时间 -12%，市场医疗品折扣 15%',
      },
      {
        level: 3,
        costTekniq: 240000,
        requiredMaterials: [
          { tplId: 'loot_blood_monitor', count: 1 },
          { tplId: 'loot_saline', count: 2 },
        ],
        effectText: '局内医疗速度额外 -18%，入局自动附带 60秒轻度镇痛缓冲',
      },
    ],
  },
  {
    id: 'workshop',
    name: '精密武器工坊',
    subtitle: '解锁手搓 5级/6级高穿甲弹药配方',
    maxLevel: 3,
    levels: [
      {
        level: 2,
        costTekniq: 130000,
        requiredMaterials: [
          { tplId: 'loot_toolset', count: 1 },
          { tplId: 'loot_screws', count: 2 },
        ],
        effectText: '解锁制造 5级穿甲弹 (5.56 M995 / 7.62 BP / SNB)',
      },
      {
        level: 3,
        costTekniq: 320000,
        requiredMaterials: [
          { tplId: 'loot_gunpowder_green', count: 2 },
          { tplId: 'loot_cpu', count: 1 },
        ],
        effectText: '解锁制造 6级绝密红弹 (M61 / 9x39 BP / .338 AP)',
      },
    ],
  },
  {
    id: 'stashExp',
    name: '立体后勤仓库',
    subtitle: '扩充局外仓库物理网格行数',
    maxLevel: 3,
    levels: [
      {
        level: 2,
        costTekniq: 160000,
        requiredMaterials: [
          { tplId: 'loot_wire', count: 1 },
          { tplId: 'loot_screws', count: 2 },
        ],
        effectText: '仓库高度扩展至 10x14 (140格)',
      },
      {
        level: 3,
        costTekniq: 390000,
        requiredMaterials: [
          { tplId: 'loot_toolset', count: 1 },
          { tplId: 'loot_battery_aa', count: 2 },
        ],
        effectText: '仓库高度扩展至 10x18 (180格)',
      },
    ],
  },
  {
    id: 'commandCenter',
    name: '战术情报指挥室',
    subtitle: '提升行动收益与免费制式装备券补给',
    maxLevel: 3,
    levels: [
      {
        level: 2,
        costTekniq: 150000,
        requiredMaterials: [{ tplId: 'loot_cpu', count: 1 }],
        effectText: '物资出售溢价 +8%，每完成一局额外补充 1 张制式装备券',
      },
      {
        level: 3,
        costTekniq: 350000,
        requiredMaterials: [
          { tplId: 'loot_ssd', count: 1 },
          { tplId: 'loot_radio', count: 1 },
        ],
        effectText: '物资出售溢价 +18%，机密行动出红率小幅上调',
      },
    ],
  },
];

export const CRAFT_RECIPES: CraftRecipeDef[] = [
  {
    id: 'craft_m995',
    outputTplId: 'ammo_556_m995',
    outputCount: 60,
    requiredWorkshopLevel: 1,
    costTekniq: 58000,
    materials: [{ tplId: 'loot_gunpowder_green', count: 1 }],
    description: '工坊批量压制60发5级M995钨芯穿甲弹（市价一半以下！）。',
  },
  {
    id: 'craft_762bp',
    outputTplId: 'ammo_762x39_bp',
    outputCount: 60,
    requiredWorkshopLevel: 2,
    costTekniq: 55000,
    materials: [{ tplId: 'loot_gunpowder_green', count: 1 }],
    description: '压制60发5级7.62 BP高穿甲弹。',
  },
  {
    id: 'craft_m61',
    outputTplId: 'ammo_762x51_m61',
    outputCount: 40,
    requiredWorkshopLevel: 2,
    costTekniq: 72000,
    materials: [
      { tplId: 'loot_gunpowder_green', count: 1 },
      { tplId: 'loot_battery_aa', count: 1 },
    ],
    description: '制造40发6级7.62x51 M61穿甲弹，击穿一切6甲。',
  },
  {
    id: 'craft_338ap',
    outputTplId: 'ammo_338_ap',
    outputCount: 15,
    requiredWorkshopLevel: 3,
    costTekniq: 62000,
    materials: [
      { tplId: 'loot_gunpowder_green', count: 1 },
      { tplId: 'loot_cpu', count: 1 },
    ],
    description: '精密组装15发.338 Lapua AP绝密重狙穿甲弹。',
  },
];
