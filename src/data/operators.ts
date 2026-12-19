import { OperatorId } from '../core/types';

export interface FullOperatorDef {
  id: OperatorId;
  codename: string;
  englishName: string;
  role: 'assault' | 'support' | 'recon' | 'engineer';
  roleLabel: string;
  accentHex: string;
  suitColorHex: string;
  description: string;
  ultimateSkill: {
    name: string;
    cooldownSec: number;
    durationSec: number;
    description: string;
  };
  tacticalGear: {
    name: string;
    charges: number;
    cooldownSec: number;
    description: string;
  };
  classGadget: {
    name: string;
    charges: number;
    cooldownSec: number;
    description: string;
  };
  passiveTrait: {
    name: string;
    description: string;
    canTacticalSlide?: boolean;
    medUseSpeedMult: number;
    damageMarkDurationSec: number;
    explosiveDamageReduction: number;
    armorDurabilityLossMult: number;
  };
}

export const OPERATORS: Record<OperatorId, FullOperatorDef> = {
  direwolf: {
    id: 'direwolf',
    codename: '红狼',
    englishName: 'DIREWOLF',
    role: 'assault',
    roleLabel: '突击位 / ASSAULT',
    accentHex: '#EF4444',
    suitColorHex: '#2c3036',
    description: '重装高机动突击干员，擅长外骨骼强突、战术滑铲近战收割与双爆破清房。',
    ultimateSkill: {
      name: '动力外骨骼超载',
      cooldownSec: 40,
      durationSec: 15,
      description: '激活期间移速+38%、开镜换弹提速、滑铲翻倍；击倒敌方立即回复45HP并延长5秒。',
    },
    tacticalGear: {
      name: '三联装腕部手炮',
      charges: 2,
      cooldownSec: 20,
      description: '左手腕部炮发射3枚延时高爆榴弹，强力清理行政楼房区与掩体死角。',
    },
    classGadget: {
      name: '破片震爆手雷',
      charges: 2,
      cooldownSec: 18,
      description: '拔销投掷反弹破片高爆雷，清剿楼梯口与室内拐角架枪敌军。',
    },
    passiveTrait: {
      name: '战术滑铲',
      description: '冲刺时按下蹲键（C/Ctrl）触发高速滑铲机动，规避火力并快速拉近身位。',
      canTacticalSlide: true,
      medUseSpeedMult: 1.0,
      damageMarkDurationSec: 0,
      explosiveDamageReduction: 0,
      armorDurabilityLossMult: 1.0,
    },
  },
  stinger: {
    id: 'stinger',
    codename: '蜂医',
    englishName: 'STINGER',
    role: 'support',
    roleLabel: '支援位 / SUPPORT',
    accentHex: '#10E8A8',
    suitColorHex: '#223635',
    description: '战地医疗支援专家，具备激素强效自愈、阻断视线的烟雾无人机与医疗信标。',
    ultimateSkill: {
      name: '激素治疗手枪',
      cooldownSec: 34,
      durationSec: 8,
      description: '注射高频再生激素，8秒内持续恢复累计110HP并附带30秒镇痛（无视黑腿减速）。',
    },
    tacticalGear: {
      name: '蜂巢烟雾无人机',
      charges: 2,
      cooldownSec: 18,
      description: '释放飞翼无人机展开浓密战术烟幕，18秒内真实阻断敌方AI视线锁定。',
    },
    classGadget: {
      name: '纳米战地医疗信标',
      charges: 1,
      cooldownSec: 24,
      description: '在地面部署医疗信标仓（14秒），持续为6.5米内友军回复生命并自动止血。',
    },
    passiveTrait: {
      name: '高效战地救护',
      description: '所有急救包、止血带、外科手术包与护甲维修使用读条速度提升35%。',
      canTacticalSlide: false,
      medUseSpeedMult: 1.35,
      damageMarkDurationSec: 0,
      explosiveDamageReduction: 0,
      armorDurabilityLossMult: 1.0,
    },
  },
  luna: {
    id: 'luna',
    codename: '露娜',
    englishName: 'LUNA',
    role: 'recon',
    roleLabel: '侦察位 / RECON',
    accentHex: '#38BDF8',
    suitColorHex: '#222b38',
    description: '情报搜集与精准射手，手持战术复合弓发射声呐与电弧箭，掌控全局视野。',
    ultimateSkill: {
      name: '声呐侦察战弓',
      cooldownSec: 32,
      durationSec: 9,
      description: '拉弓发射声呐探测箭，展开全息扫描穹顶隔墙红色高亮42米内所有敌对单位。',
    },
    tacticalGear: {
      name: '高压电弧箭矢',
      charges: 2,
      cooldownSec: 18,
      description: '拉弓射出电击箭，在落点展开6.5米高压电弧力场持续电击并大幅减速敌军。',
    },
    classGadget: {
      name: '激光索敌感应器',
      charges: 2,
      cooldownSec: 20,
      description: '部署三脚架战术雷达信标，16秒内自动扫描并隔墙标记18米内所有敌人。',
    },
    passiveTrait: {
      name: '敌情追踪标记',
      description: '对敌人造成任意伤害后，将在4.5秒内保留其位置轮廓追踪标记。',
      canTacticalSlide: false,
      medUseSpeedMult: 1.0,
      damageMarkDurationSec: 4.5,
      explosiveDamageReduction: 0,
      armorDurabilityLossMult: 1.0,
    },
  },
  shepherd: {
    id: 'shepherd',
    codename: '牧羊人',
    englishName: 'SHEPHERD',
    role: 'engineer',
    roleLabel: '工程位 / ENGINEER',
    accentHex: '#F59E0B',
    suitColorHex: '#322e25',
    description: '阵地防守与反制大师，能架设真实挡子弹的防弹掩体屏障与声波压制无人机。',
    ultimateSkill: {
      name: '声波震慑无人机',
      cooldownSec: 40,
      durationSec: 11,
      description: '派出4旋翼声波无人机推进压制，大幅削减15米内敌方射速(-45%)与移速(-40%)。',
    },
    tacticalGear: {
      name: '声波感应阔剑雷',
      charges: 2,
      cooldownSec: 20,
      description: '在地面或门口部署声波感应陷阱，敌方靠近3.8米立即震荡爆破碎甲。',
    },
    classGadget: {
      name: '防弹战术掩体屏障',
      charges: 1,
      cooldownSec: 24,
      description: '在身前展开一面2.4米宽带有防弹观察窗的实体钢制掩体墙，真实阻挡敌方弹道25秒！',
    },
    passiveTrait: {
      name: '防爆减震装甲',
      description: '受到的爆炸伤害降低30%，穿戴头盔与护甲耐久损耗减少15%。',
      canTacticalSlide: false,
      medUseSpeedMult: 1.0,
      damageMarkDurationSec: 0,
      explosiveDamageReduction: 0.3,
      armorDurabilityLossMult: 0.85,
    },
  },
};

export const OPERATOR_LIST: FullOperatorDef[] = Object.values(OPERATORS);
