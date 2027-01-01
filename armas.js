/**
 * armas.js — Catálogo de armas, categorias e meshes 3D
 *
 * API:
 *   WEAPON_CATALOG          — lista completa de armas
 *   getWeaponById(id)
 *   createWeaponMesh(def)   — Group THREE da arma (eixo principal +Y)
 *   applyWeaponToPlayer(player, weaponId)
 *   getShopWeapons()
 *   WEAPON_CATEGORIES
 *   WEAPON_RARITY_COLOR
 */
(function (global) {
    'use strict';

    const RARITY_COLOR = {
        common: '#94a3b8',
        uncommon: '#22c55e',
        rare: '#3b82f6',
        epic: '#a855f7',
        legendary: '#f59e0b'
    };

    /** Categorias com defaults de combate e pose */
    const WEAPON_CATEGORIES = {
        sword: {
            label: 'Espada',
            icon: 'fa-khanda',
            defaultDuration: 0.38,
            defaultRange: 3.7,
            hold: { pos: [0.05, -1.0, 0.12], rot: [Math.PI / 2.8, 0, -0.15], scale: 1 }
        },
        greatsword: {
            label: 'Espada Grande',
            icon: 'fa-khanda',
            defaultDuration: 0.52,
            defaultRange: 4.4,
            hold: { pos: [0.06, -1.15, 0.14], rot: [Math.PI / 2.6, 0, -0.12], scale: 1.15 }
        },
        axe: {
            label: 'Machado',
            icon: 'fa-axe',
            defaultDuration: 0.48,
            defaultRange: 3.5,
            hold: { pos: [0.04, -0.95, 0.10], rot: [Math.PI / 2.5, 0.1, -0.2], scale: 1 }
        },
        hammer: {
            label: 'Martelo',
            icon: 'fa-hammer',
            defaultDuration: 0.58,
            defaultRange: 3.3,
            hold: { pos: [0.05, -0.9, 0.08], rot: [Math.PI / 2.4, 0, -0.1], scale: 1 }
        },
        mace: {
            label: 'Maça',
            icon: 'fa-gavel',
            defaultDuration: 0.45,
            defaultRange: 3.4,
            // Empunhadura na mão (y≈-1.05), maça vertical apontando para cima
            hold: { pos: [0.04, -1.02, 0.12], rot: [Math.PI / 2.15, 0.05, -0.1], scale: 1 }
        },
        spear: {
            label: 'Lança',
            icon: 'fa-staff',
            defaultDuration: 0.36,
            defaultRange: 4.8,
            // Empunhadura alinhada com a mão (y≈-1.0) e lança apontando para frente
            hold: { pos: [0.04, -1.02, 0.10], rot: [Math.PI / 2.05, 0.05, -0.08], scale: 1 }
        },
        dagger: {
            label: 'Adaga',
            icon: 'fa-knife',
            defaultDuration: 0.22,
            defaultRange: 2.6,
            // Na mão (não no antebraço)
            hold: { pos: [0.05, -1.02, 0.14], rot: [Math.PI / 2.2, 0.08, -0.2], scale: 0.9 }
        },
        magical: {
            label: 'Arma Mágica',
            icon: 'fa-wand-magic-sparkles',
            defaultDuration: 0.40,
            defaultRange: 4.0,
            hold: { pos: [0.05, -1.0, 0.12], rot: [Math.PI / 2.8, 0, -0.15], scale: 1 }
        }
    };

    /**
     * Catálogo completo. IDs existentes preservados.
     * category, attackDuration, type extras são novos e opcionais.
     */
    const WEAPON_CATALOG = [
        // ── ESPADAS BÁSICAS / PROGRESSÃO (IDs legados mantidos) ──
        {
            id: 'sword_iron',
            name: 'Espada de Ferro',
            desc: 'Lâmina básica e resistente. Tipo: Espada · Dano 22 · Alcance médio · Velocidade média.',
            icon: 'fa-khanda',
            price: 0,
            damage: 22,
            range: 3.6,
            attackDuration: 0.38,
            rarity: 'common',
            category: 'sword',
            style: 'iron'
        },
        {
            id: 'sword_steel',
            name: 'Espada de Aço',
            desc: 'Aço temperado. Tipo: Espada · Dano 32 · Alcance médio · Velocidade média.',
            icon: 'fa-khanda',
            price: 90,
            damage: 32,
            range: 3.8,
            attackDuration: 0.37,
            rarity: 'uncommon',
            category: 'sword',
            style: 'steel'
        },
        {
            id: 'sword_knight',
            name: 'Espada do Cavaleiro',
            desc: 'Lâmina longa de elite. Tipo: Espada · Dano 42 · Alcance médio-longo · Velocidade média.',
            icon: 'fa-chess-knight',
            price: 160,
            damage: 42,
            range: 4.0,
            attackDuration: 0.39,
            rarity: 'rare',
            category: 'sword',
            style: 'knight'
        },
        {
            id: 'sword_flame',
            name: 'Lâmina Flamejante',
            desc: 'Fogo na borda. Tipo: Espada Mágica · Dano 55 · Alcance médio-longo · Velocidade média.',
            icon: 'fa-fire',
            price: 260,
            damage: 55,
            range: 4.1,
            attackDuration: 0.40,
            rarity: 'epic',
            category: 'magical',
            style: 'flame'
        },
        {
            id: 'sword_shadow',
            name: 'Gume das Sombras',
            desc: 'Aço negro. Tipo: Espada · Dano 68 · Alcance longo · Velocidade média.',
            icon: 'fa-moon',
            price: 380,
            damage: 68,
            range: 4.3,
            attackDuration: 0.38,
            rarity: 'legendary',
            category: 'sword',
            style: 'shadow'
        },
        {
            id: 'sword_crystal',
            name: 'Espada de Cristal',
            desc: 'Cristal místico. Tipo: Espada Mágica · Dano 80 · Alcance longo · Velocidade média.',
            icon: 'fa-gem',
            price: 520,
            damage: 80,
            range: 4.5,
            attackDuration: 0.40,
            rarity: 'legendary',
            category: 'magical',
            style: 'crystal'
        },

        // ── ESPADAS ADICIONAIS ──
        {
            id: 'sword_rusty',
            name: 'Espada Enferrujada',
            desc: 'Velha e desgastada, mas ainda corta. Tipo: Espada · Dano 16 · Alcance curto-médio.',
            icon: 'fa-khanda',
            price: 15,
            damage: 16,
            range: 3.4,
            attackDuration: 0.40,
            rarity: 'common',
            category: 'sword',
            style: 'rusty'
        },
        {
            id: 'sword_reinforced',
            name: 'Espada de Aço Reforçado',
            desc: 'Aço reforçado com nervuras. Tipo: Espada · Dano 48 · Alcance médio.',
            icon: 'fa-khanda',
            price: 210,
            damage: 48,
            range: 3.9,
            attackDuration: 0.38,
            rarity: 'rare',
            category: 'sword',
            style: 'steel'
        },
        {
            id: 'sword_elite_knight',
            name: 'Espada do Cavaleiro de Elite',
            desc: 'Forjada para a guarda real. Tipo: Espada · Dano 58 · Alcance médio-longo.',
            icon: 'fa-chess-knight',
            price: 320,
            damage: 58,
            range: 4.15,
            attackDuration: 0.37,
            rarity: 'epic',
            category: 'sword',
            style: 'knight'
        },
        {
            id: 'sword_royal',
            name: 'Espada da Guarda Real',
            desc: 'Símbolo de autoridade e poder. Tipo: Espada · Dano 72 · Alcance longo.',
            icon: 'fa-crown',
            price: 450,
            damage: 72,
            range: 4.35,
            attackDuration: 0.36,
            rarity: 'legendary',
            category: 'sword',
            style: 'royal'
        },

        // ── GREATSWORDS ──
        {
            id: 'greatsword_iron',
            name: 'Espada Grande de Ferro',
            desc: 'Duas mãos. Alto dano, mais lenta. Tipo: Espada Grande · Dano 38 · Alcance longo · Lenta.',
            icon: 'fa-khanda',
            price: 140,
            damage: 38,
            range: 4.3,
            attackDuration: 0.55,
            rarity: 'uncommon',
            category: 'greatsword',
            style: 'iron'
        },
        {
            id: 'greatsword_steel',
            name: 'Espada Grande de Aço',
            desc: 'Lâmina massiva de aço. Tipo: Espada Grande · Dano 52 · Alcance longo · Lenta.',
            icon: 'fa-khanda',
            price: 240,
            damage: 52,
            range: 4.5,
            attackDuration: 0.52,
            rarity: 'rare',
            category: 'greatsword',
            style: 'steel'
        },
        {
            id: 'greatsword_crystal',
            name: 'Espada Grande de Cristal',
            desc: 'Lâmina cristalina lendária. Tipo: Espada Grande · Dano 88 · Alcance muito longo · Lenta.',
            icon: 'fa-gem',
            price: 580,
            damage: 88,
            range: 4.9,
            attackDuration: 0.54,
            rarity: 'legendary',
            category: 'greatsword',
            style: 'crystal'
        },

        // ── MACHADOS ──
        {
            id: 'axe_woodcutter',
            name: 'Machado de Lenhador',
            desc: 'Ferramenta adaptada ao combate. Tipo: Machado · Dano 20 · Alcance médio · Médio-lento.',
            icon: 'fa-axe',
            price: 35,
            damage: 20,
            range: 3.3,
            attackDuration: 0.46,
            rarity: 'common',
            category: 'axe',
            style: 'wood'
        },
        {
            id: 'axe_iron',
            name: 'Machado de Ferro',
            desc: 'Cabeça pesada de ferro. Tipo: Machado · Dano 30 · Alcance médio · Médio-lento.',
            icon: 'fa-axe',
            price: 85,
            damage: 30,
            range: 3.5,
            attackDuration: 0.48,
            rarity: 'common',
            category: 'axe',
            style: 'iron'
        },
        {
            id: 'axe_steel',
            name: 'Machado de Batalha de Aço',
            desc: 'Machado de guerra temperado. Tipo: Machado · Dano 45 · Alcance médio · Médio-lento.',
            icon: 'fa-axe',
            price: 175,
            damage: 45,
            range: 3.6,
            attackDuration: 0.47,
            rarity: 'uncommon',
            category: 'axe',
            style: 'steel'
        },
        {
            id: 'axe_reinforced',
            name: 'Machado de Batalha Reforçado',
            desc: 'Reforçado para impacto brutal. Tipo: Machado · Dano 58 · Alcance médio.',
            icon: 'fa-axe',
            price: 280,
            damage: 58,
            range: 3.7,
            attackDuration: 0.50,
            rarity: 'rare',
            category: 'axe',
            style: 'steel'
        },
        {
            id: 'axe_medieval',
            name: 'Machado Medieval',
            desc: 'Lâmina de aço em meia-lua presa a um cabo de madeira enrolado em corda. Tipo: Machado · Dano 38 · Alcance médio · Médio.',
            icon: 'fa-axe',
            price: 120,
            damage: 38,
            range: 3.5,
            attackDuration: 0.48,
            rarity: 'uncommon',
            category: 'axe',
            style: 'medieval'
        },
        {
            id: 'axe_berserker',
            name: 'Machado do Berserker',
            desc: 'Fúria em forma de lâmina. Tipo: Machado · Dano 70 · Alcance médio · Lento.',
            icon: 'fa-axe',
            price: 390,
            damage: 70,
            range: 3.8,
            attackDuration: 0.52,
            rarity: 'epic',
            category: 'axe',
            style: 'berserker'
        },
        {
            id: 'axe_flame',
            name: 'Machado Flamejante',
            desc: 'Fogo e aço unidos. Tipo: Machado Mágico · Dano 78 · Alcance médio.',
            icon: 'fa-fire',
            price: 480,
            damage: 78,
            range: 3.9,
            attackDuration: 0.50,
            rarity: 'legendary',
            category: 'axe',
            style: 'flame'
        },
        {
            id: 'axe_inferno',
            name: 'Machado Infernal Lendário',
            desc: 'Chamas eternas. Tipo: Machado Lendário · Dano 92 · Alcance médio-longo.',
            icon: 'fa-fire',
            price: 620,
            damage: 92,
            range: 4.1,
            attackDuration: 0.53,
            rarity: 'legendary',
            category: 'axe',
            style: 'inferno'
        },
        {
            id: 'axe_frost',
            name: 'Machado de Gelo Eterno',
            desc: 'Cristais de gelo enfeitiçados. Tipo: Machado Mágico · Dano 76 · Alcance médio · Enxerto de gelo.',
            icon: 'fa-snowflake',
            price: 460,
            damage: 76,
            range: 3.85,
            attackDuration: 0.49,
            rarity: 'legendary',
            category: 'axe',
            style: 'frost'
        },
        {
            id: 'axe_shadow',
            name: 'Machado das Sombras',
            desc: 'Forjado nas trevas. Tipo: Machado Sombrio · Dano 72 · Alcance médio · Absorção de sombra.',
            icon: 'fa-moon',
            price: 440,
            damage: 72,
            range: 3.8,
            attackDuration: 0.48,
            rarity: 'epic',
            category: 'axe',
            style: 'shadow'
        },
        {
            id: 'axe_crystal',
            name: 'Machado Cristalino',
            desc: 'Lâmina de cristal puro. Tipo: Machado Místico · Dano 84 · Alcance médio-longo · Refração.',
            icon: 'fa-gem',
            price: 550,
            damage: 84,
            range: 4.0,
            attackDuration: 0.46,
            rarity: 'legendary',
            category: 'axe',
            style: 'crystal'
        },
        {
            id: 'axe_defenser',
            name: 'Machado Defensivo do Guarda',
            desc: 'Grande machado defensivo. Tipo: Machado · Dano 66 · Alcance médio. (Defensor)',
            icon: 'fa-axe',
            price: 320,
            damage: 66,
            range: 3.7,
            attackDuration: 0.51,
            rarity: 'rare',
            category: 'axe',
            style: 'steel'
        },

        // ── MARTELOS ──
        {
            id: 'hammer_training',
            name: 'Martelo de Treino',
            desc: 'Pesado e lento, ideal para aprender. Tipo: Martelo · Dano 24 · Alcance curto-médio · Muito lento.',
            icon: 'fa-hammer',
            price: 40,
            damage: 24,
            range: 3.1,
            attackDuration: 0.58,
            rarity: 'common',
            category: 'hammer',
            style: 'wood'
        },
        {
            id: 'hammer_iron',
            name: 'Martelo de Guerra de Ferro',
            desc: 'Impacto devastador. Tipo: Martelo · Dano 40 · Alcance médio · Muito lento.',
            icon: 'fa-hammer',
            price: 120,
            damage: 40,
            range: 3.3,
            attackDuration: 0.60,
            rarity: 'uncommon',
            category: 'hammer',
            style: 'iron'
        },
        {
            id: 'hammer_steel',
            name: 'Martelo de Guerra de Aço',
            desc: 'Aço maciço. Tipo: Martelo · Dano 55 · Alcance médio · Muito lento.',
            icon: 'fa-hammer',
            price: 220,
            damage: 55,
            range: 3.4,
            attackDuration: 0.58,
            rarity: 'rare',
            category: 'hammer',
            style: 'steel'
        },
        {
            id: 'hammer_reinforced',
            name: 'Martelo de Guerra Reforçado',
            desc: 'Reforçado com placas. Tipo: Martelo · Dano 68 · Alcance médio.',
            icon: 'fa-hammer',
            price: 340,
            damage: 68,
            range: 3.5,
            attackDuration: 0.60,
            rarity: 'epic',
            category: 'hammer',
            style: 'steel'
        },
        {
            id: 'hammer_thunder',
            name: 'Martelo do Trovão',
            desc: 'Relâmpago no impacto. Tipo: Martelo Mágico · Dano 85 · Alcance médio · Muito lento.',
            icon: 'fa-bolt',
            price: 520,
            damage: 85,
            range: 3.6,
            attackDuration: 0.62,
            rarity: 'legendary',
            category: 'hammer',
            style: 'thunder'
        },
        {
            id: 'hammer_titan',
            name: 'Martelo Titã',
            desc: 'Força dos gigantes. Tipo: Martelo Lendário · Dano 98 · Alcance médio-longo.',
            icon: 'fa-hammer',
            price: 680,
            damage: 98,
            range: 3.8,
            attackDuration: 0.65,
            rarity: 'legendary',
            category: 'hammer',
            style: 'titan'
        },

        // ── MAÇAS ──
        {
            id: 'mace_iron',
            name: 'Maça de Ferro',
            desc: 'Cabeça redonda de ferro. Tipo: Maça · Dano 28 · Alcance médio · Médio.',
            icon: 'fa-gavel',
            price: 70,
            damage: 28,
            range: 3.3,
            attackDuration: 0.44,
            rarity: 'common',
            category: 'mace',
            style: 'iron'
        },
        {
            id: 'mace_spiked',
            name: 'Maça Espinhada',
            desc: 'Espinhos para perfurar. Tipo: Maça · Dano 38 · Alcance médio.',
            icon: 'fa-gavel',
            price: 130,
            damage: 38,
            range: 3.4,
            attackDuration: 0.45,
            rarity: 'uncommon',
            category: 'mace',
            style: 'spiked'
        },
        {
            id: 'mace_heavy',
            name: 'Maça Pesada Espinhada',
            desc: 'Impacto e perfuração. Tipo: Maça · Dano 52 · Alcance médio.',
            icon: 'fa-gavel',
            price: 250,
            damage: 52,
            range: 3.5,
            attackDuration: 0.48,
            rarity: 'rare',
            category: 'mace',
            style: 'spiked'
        },
        {
            id: 'mace_guardian',
            name: 'Maça do Guardião',
            desc: 'Arma defensiva e ofensiva. Tipo: Maça · Dano 64 · Alcance médio.',
            icon: 'fa-shield-halved',
            price: 360,
            damage: 64,
            range: 3.6,
            attackDuration: 0.46,
            rarity: 'epic',
            category: 'mace',
            style: 'guardian'
        },
        {
            id: 'mace_enchanted',
            name: 'Maça Encantada',
            desc: 'Energia mágica pulsante. Tipo: Maça Mágica · Dano 76 · Alcance médio.',
            icon: 'fa-wand-magic-sparkles',
            price: 470,
            damage: 76,
            range: 3.7,
            attackDuration: 0.45,
            rarity: 'legendary',
            category: 'mace',
            style: 'enchanted'
        },
        {
            id: 'mace_crystal',
            name: 'Maça de Cristal',
            desc: 'Cristal brilhante e duro. Tipo: Maça Lendária · Dano 90 · Alcance médio-longo.',
            icon: 'fa-gem',
            price: 600,
            damage: 90,
            range: 3.9,
            attackDuration: 0.47,
            rarity: 'legendary',
            category: 'mace',
            style: 'crystal'
        },

        // ── LANÇAS ──
        {
            id: 'spear_wooden',
            name: 'Lança de Madeira',
            desc: 'Haste longa e ponta afiada. Tipo: Lança · Dano 18 · Alcance longo · Rápida.',
            icon: 'fa-staff',
            price: 30,
            damage: 18,
            range: 4.5,
            attackDuration: 0.34,
            rarity: 'common',
            category: 'spear',
            style: 'wood'
        },
        {
            id: 'spear_iron',
            name: 'Lança de Ferro',
            desc: 'Ponta de ferro resistente. Tipo: Lança · Dano 28 · Alcance longo · Rápida.',
            icon: 'fa-staff',
            price: 80,
            damage: 28,
            range: 4.7,
            attackDuration: 0.35,
            rarity: 'common',
            category: 'spear',
            style: 'iron'
        },
        {
            id: 'spear_steel',
            name: 'Lança de Aço',
            desc: 'Haste metálica e ponta afiada. Tipo: Lança · Dano 40 · Alcance muito longo.',
            icon: 'fa-staff',
            price: 160,
            damage: 40,
            range: 5.0,
            attackDuration: 0.36,
            rarity: 'uncommon',
            category: 'spear',
            style: 'steel'
        },
        {
            id: 'spear_elite',
            name: 'Lança do Cavaleiro de Elite',
            desc: 'Lança de formação real. Tipo: Lança · Dano 54 · Alcance muito longo.',
            icon: 'fa-staff',
            price: 290,
            damage: 54,
            range: 5.2,
            attackDuration: 0.35,
            rarity: 'rare',
            category: 'spear',
            style: 'knight'
        },
        {
            id: 'spear_crystal',
            name: 'Lança de Cristal',
            desc: 'Ponta cristalina brilhante. Tipo: Lança Mágica · Dano 68 · Alcance extremo.',
            icon: 'fa-gem',
            price: 420,
            damage: 68,
            range: 5.4,
            attackDuration: 0.36,
            rarity: 'epic',
            category: 'spear',
            style: 'crystal'
        },
        {
            id: 'spear_dragon',
            name: 'Lança do Dragão',
            desc: 'Inspirada em dragões antigos. Tipo: Lança Lendária · Dano 84 · Alcance extremo.',
            icon: 'fa-dragon',
            price: 560,
            damage: 84,
            range: 5.6,
            attackDuration: 0.38,
            rarity: 'legendary',
            category: 'spear',
            style: 'dragon'
        },

        // ── ADAGAS ──
        {
            id: 'dagger_iron',
            name: 'Adaga de Ferro',
            desc: 'Pequena e rápida. Tipo: Adaga · Dano 14 · Alcance curto · Muito rápida.',
            icon: 'fa-knife',
            price: 25,
            damage: 14,
            range: 2.5,
            attackDuration: 0.22,
            rarity: 'common',
            category: 'dagger',
            style: 'iron'
        },
        {
            id: 'dagger_hunter',
            name: 'Adaga do Caçador',
            desc: 'Perfeita para golpes rápidos. Tipo: Adaga · Dano 20 · Alcance curto · Muito rápida.',
            icon: 'fa-knife',
            price: 65,
            damage: 20,
            range: 2.6,
            attackDuration: 0.20,
            rarity: 'common',
            category: 'dagger',
            style: 'steel'
        },
        {
            id: 'dagger_assassin',
            name: 'Adaga do Assassino',
            desc: 'Silenciosa e letal. Tipo: Adaga · Dano 30 · Alcance curto · Extremamente rápida.',
            icon: 'fa-knife',
            price: 145,
            damage: 30,
            range: 2.7,
            attackDuration: 0.18,
            rarity: 'uncommon',
            category: 'dagger',
            style: 'shadow'
        },
        {
            id: 'dagger_elite',
            name: 'Adaga de Elite do Assassino',
            desc: 'Aço negro afiado. Tipo: Adaga · Dano 42 · Alcance curto · Extremamente rápida.',
            icon: 'fa-knife',
            price: 270,
            damage: 42,
            range: 2.8,
            attackDuration: 0.17,
            rarity: 'rare',
            category: 'dagger',
            style: 'shadow'
        },
        {
            id: 'dagger_shadow',
            name: 'Adaga das Sombras',
            desc: 'Energia sombria. Tipo: Adaga Mágica · Dano 55 · Alcance curto · Extremamente rápida.',
            icon: 'fa-moon',
            price: 400,
            damage: 55,
            range: 2.9,
            attackDuration: 0.16,
            rarity: 'epic',
            category: 'dagger',
            style: 'shadow'
        },
        {
            id: 'dagger_phantom',
            name: 'Lâmina Fantasma',
            desc: 'Quase invisível no golpe. Tipo: Adaga Lendária · Dano 68 · Alcance curto · Instantânea.',
            icon: 'fa-ghost',
            price: 540,
            damage: 68,
            range: 3.0,
            attackDuration: 0.15,
            rarity: 'legendary',
            category: 'dagger',
            style: 'phantom'
        },
        {
            id: 'dagger_crystal',
            name: 'Adaga de Cristal',
            desc: 'Cristal cortante e brilhante. Tipo: Adaga Lendária · Dano 62 · Alcance curto · Muito rápida.',
            icon: 'fa-gem',
            price: 500,
            damage: 62,
            range: 2.85,
            attackDuration: 0.17,
            rarity: 'legendary',
            category: 'dagger',
            style: 'crystal'
        },

        // ── EXPLORADOR (exclusivas / temáticas) ──
        {
            id: 'explorer_short_sword',
            name: 'Espada Curta do Explorador',
            desc: 'Leve e equilibrada para aventuras. Tipo: Espada · Dano 34 · Alcance médio · Rápida. (Explorador)',
            icon: 'fa-compass',
            price: 150,
            damage: 34,
            range: 3.5,
            attackDuration: 0.32,
            rarity: 'uncommon',
            category: 'sword',
            style: 'explorer',
            skinBonus: 'explorador'
        },
        {
            id: 'explorer_hunter_spear',
            name: 'Lança do Caçador',
            desc: 'Longa e ágil para exploração. Tipo: Lança · Dano 36 · Alcance muito longo · Rápida. (Explorador)',
            icon: 'fa-compass',
            price: 185,
            damage: 36,
            range: 5.1,
            attackDuration: 0.32,
            rarity: 'uncommon',
            category: 'spear',
            style: 'explorer',
            skinBonus: 'explorador'
        },
        {
            id: 'explorer_survival_axe',
            name: 'Machado de Sobrevivência',
            desc: 'Prático e balanceado. Tipo: Machado · Dano 42 · Alcance médio. (Explorador)',
            icon: 'fa-compass',
            price: 195,
            damage: 42,
            range: 3.5,
            attackDuration: 0.42,
            rarity: 'rare',
            category: 'axe',
            style: 'explorer',
            skinBonus: 'explorador'
        },
        {
            id: 'explorer_dagger',
            name: 'Adaga do Explorador',
            desc: 'Rápida e leve. Tipo: Adaga · Dano 26 · Alcance curto · Extremamente rápida. (Explorador)',
            icon: 'fa-compass',
            price: 120,
            damage: 26,
            range: 2.55,
            attackDuration: 0.18,
            rarity: 'uncommon',
            category: 'dagger',
            style: 'explorer',
            skinBonus: 'explorador'
        },
        {
            id: 'explorer_compass_blade',
            name: 'Lâmina da Bússola Ancestral',
            desc: 'Arma mágica de aventureiros lendários. Tipo: Espada Mágica · Dano 66 · Alcance médio · Rápida. (Explorador)',
            icon: 'fa-compass',
            price: 480,
            damage: 66,
            range: 3.9,
            attackDuration: 0.30,
            rarity: 'legendary',
            category: 'magical',
            style: 'compass',
            skinBonus: 'explorador'
        },

        // ── DEFENSOR (exclusivas / temáticas) ──
        {
            id: 'defender_sword',
            name: 'Espada do Defensor',
            desc: 'Forte e confiável. Tipo: Espada · Dano 40 · Alcance médio. (Defensor)',
            icon: 'fa-shield-halved',
            price: 170,
            damage: 40,
            range: 3.8,
            attackDuration: 0.40,
            rarity: 'uncommon',
            category: 'sword',
            style: 'defender',
            skinBonus: 'defensor'
        },
        {
            id: 'defender_mace',
            name: 'Maça do Guardião',
            desc: 'Contundente e defensiva. Tipo: Maça · Dano 48 · Alcance médio. (Defensor)',
            icon: 'fa-shield-halved',
            price: 200,
            damage: 48,
            range: 3.5,
            attackDuration: 0.46,
            rarity: 'rare',
            category: 'mace',
            style: 'defender',
            skinBonus: 'defensor'
        },
        {
            id: 'defender_war_hammer',
            name: 'Martelo de Guerra Pesado',
            desc: 'Lento mas devastador. Tipo: Martelo · Dano 62 · Alcance médio · Muito lento. (Defensor)',
            icon: 'fa-shield-halved',
            price: 310,
            damage: 62,
            range: 3.4,
            attackDuration: 0.58,
            rarity: 'rare',
            category: 'hammer',
            style: 'defender',
            skinBonus: 'defensor'
        },
        {
            id: 'defender_fortress_axe',
            name: 'Machado da Fortaleza',
            desc: 'Grande machado defensivo. Tipo: Machado · Dano 66 · Alcance médio. (Defensor)',
            icon: 'fa-shield-halved',
            price: 350,
            damage: 66,
            range: 3.7,
            attackDuration: 0.50,
            rarity: 'epic',
            category: 'axe',
            style: 'defender',
            skinBonus: 'defensor'
        },
        {
            id: 'defender_royal_greatsword',
            name: 'Espada Grande Real do Defensor',
            desc: 'Arma premium de combate poderoso. Tipo: Espada Grande · Dano 82 · Alcance longo · Lenta. (Defensor)',
            icon: 'fa-crown',
            price: 550,
            damage: 82,
            range: 4.6,
            attackDuration: 0.55,
            rarity: 'legendary',
            category: 'greatsword',
            style: 'royal',
            skinBonus: 'defensor'
        }
    ];

    function getWeaponById(id) {
        if (!id) return WEAPON_CATALOG[0];
        return WEAPON_CATALOG.find(w => w.id === id) || WEAPON_CATALOG[0];
    }

    function _mats(style) {
        const presets = {
            iron: { blade: 0xc0c8d0, guard: 0xd97706, hilt: 0x5c4033, emissive: 0x000000, emi: 0 },
            steel: { blade: 0xe2e8f0, guard: 0x94a3b8, hilt: 0x44403c, emissive: 0x000000, emi: 0 },
            knight: { blade: 0xf8fafc, guard: 0xfbbf24, hilt: 0x1e3a8a, emissive: 0x000000, emi: 0 },
            flame: { blade: 0xf97316, guard: 0x7c2d12, hilt: 0x292524, emissive: 0xff4500, emi: 0.45 },
            shadow: { blade: 0x1e1b4b, guard: 0x4c1d95, hilt: 0x0f172a, emissive: 0x6366f1, emi: 0.35 },
            crystal: { blade: 0x67e8f9, guard: 0xa78bfa, hilt: 0x312e81, emissive: 0x22d3ee, emi: 0.55 },
            rusty: { blade: 0xa16207, guard: 0x78350f, hilt: 0x44403c, emissive: 0x000000, emi: 0 },
            royal: { blade: 0xfef3c7, guard: 0xf59e0b, hilt: 0x1e3a8a, emissive: 0xfbbf24, emi: 0.2 },
            wood: { blade: 0x78716c, guard: 0x5c4033, hilt: 0x44403c, emissive: 0x000000, emi: 0 },
            berserker: { blade: 0xef4444, guard: 0x7f1d1d, hilt: 0x292524, emissive: 0xdc2626, emi: 0.25 },
            inferno: { blade: 0xff4500, guard: 0x7c2d12, hilt: 0x1c1917, emissive: 0xff6600, emi: 0.6 },
            thunder: { blade: 0x38bdf8, guard: 0x1e3a8a, hilt: 0x0f172a, emissive: 0x0ea5e9, emi: 0.5 },
            titan: { blade: 0xcbd5e1, guard: 0x64748b, hilt: 0x334155, emissive: 0x94a3b8, emi: 0.15 },
            spiked: { blade: 0xa1a1aa, guard: 0x52525b, hilt: 0x3f3f46, emissive: 0x000000, emi: 0 },
            guardian: { blade: 0x93c5fd, guard: 0x1d4ed8, hilt: 0x1e3a8a, emissive: 0x3b82f6, emi: 0.2 },
            enchanted: { blade: 0xc084fc, guard: 0x6b21a8, hilt: 0x3b0764, emissive: 0xa855f7, emi: 0.4 },
            dragon: { blade: 0xf97316, guard: 0x9a3412, hilt: 0x431407, emissive: 0xea580c, emi: 0.35 },
            phantom: { blade: 0xe0e7ff, guard: 0x6366f1, hilt: 0x312e81, emissive: 0xa5b4fc, emi: 0.45 },
            explorer: { blade: 0xd4a574, guard: 0x4ade80, hilt: 0x3f6212, emissive: 0x22c55e, emi: 0.12 },
            defender: { blade: 0xb0bec8, guard: 0x1d4ed8, hilt: 0x1e3a8a, emissive: 0x3b82f6, emi: 0.15 },
            compass: { blade: 0xfbbf24, guard: 0x065f46, hilt: 0x3f6212, emissive: 0xf59e0b, emi: 0.4 }
        };
        return presets[style] || presets.iron;
    }

    function _stdMats(c) {
        return {
            blade: new THREE.MeshStandardMaterial({
                color: c.blade, metalness: 0.85, roughness: 0.22,
                emissive: c.emissive, emissiveIntensity: c.emi
            }),
            guard: new THREE.MeshStandardMaterial({
                color: c.guard, metalness: 0.7, roughness: 0.35
            }),
            hilt: new THREE.MeshStandardMaterial({
                color: c.hilt, roughness: 0.85, metalness: 0.1
            })
        };
    }

    // ─── MESH BUILDERS ───────────────────────────────────────

    // ─── MODELOS VARIADOS: perfil da lâmina, guarda, pomo e cabeças próprias de cada arma ───
    const _V = THREE.Vector3, _UP = new THREE.Vector3(0, 1, 0);
    function _part(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m;
    }
    function _spike(g, mat, dir, dist, r, h, seg = 5) {
        const d = dir.clone().normalize(), m = _part(g, new THREE.ConeGeometry(r, h, seg), mat);
        m.position.copy(d).multiplyScalar(dist + h / 2); m.quaternion.setFromUnitVectors(_UP, d); return m;
    }
    function _glow(c, op) {
        return new THREE.MeshStandardMaterial({ color: c.emissive, emissive: c.emissive, emissiveIntensity: 0.9, metalness: 0.2, roughness: 0.3, transparent: !!op, opacity: op || 1, depthWrite: !op });
    }
    // [fração do comprimento, meia-largura relativa]; o último ponto é a ponta
    const PROFILES = {
        str: [[0, 1], [0.88, 1], [1, 0]], broad: [[0, 1.1], [0.55, 1.25], [0.9, 1], [1, 0]],
        leaf: [[0, 0.7], [0.4, 1.25], [0.8, 0.8], [1, 0]], scim: [[0, 0.6], [0.65, 1.2], [0.9, 1.1], [1, 0]],
        kat: [[0, 0.8], [0.9, 0.8], [0.97, 0.5], [1, 0]], rap: [[0, 0.5], [0.95, 0.3], [1, 0]],
        wave: [[0, 1], [0.15, 1.35], [0.3, 0.9], [0.45, 1.35], [0.6, 0.9], [0.75, 1.3], [0.9, 0.8], [1, 0]],
        jag: [[0, 0.8], [0.25, 1.3], [0.4, 0.8], [0.6, 1.2], [0.8, 0.6], [1, 0]],
        cleav: [[0, 1.2], [0.85, 1.3], [0.97, 0.6], [1, 0]]
    };
    function _bladeGeo(len, w, t, prof, curve) {
        const R = PROFILES[prof].map(([f, k]) => [w * k, len * f]), cx = y => curve * len * Math.pow(y / len, 2);
        const sh = new THREE.Shape(); sh.moveTo(-R[0][0], 0);
        R.forEach(([x, y]) => sh.lineTo(x + cx(y), y));
        for (let i = R.length - 1; i >= 0; i--) sh.lineTo(-R[i][0] + cx(R[i][1]), R[i][1]);
        const geo = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
        geo.translate(0, 0, -t / 2); return geo;
    }
    function _guard(g, kind, gw, m, y) {
        const add = (geo, x, yy, z, rx, ry, rz) => _part(g, geo, m.guard, x, y + yy, z, rx, ry, rz);
        if (kind === 'disc') add(new THREE.CylinderGeometry(gw * 0.42, gw * 0.42, 0.05, 16), 0, 0, 0);
        else if (kind === 'cup') {
            add(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.02, 0);
            add(new THREE.TorusGeometry(0.2, 0.02, 6, 16), 0, 0.02, 0, Math.PI / 2);
        } else {
            add(new THREE.BoxGeometry(kind === 'claw' ? gw * 0.5 : gw, 0.09, 0.16), 0, 0, 0);
            for (const sx of [-1, 1]) {
                if (kind === 'wing') add(new THREE.BoxGeometry(0.14, 0.1, 0.14), sx * gw / 2, 0.07, 0, 0, 0, sx * 0.7);
                if (kind === 'curve') add(new THREE.TorusGeometry(0.13, 0.03, 6, 10, Math.PI), sx * gw * 0.4, 0.06, 0, 0, 0, -sx * Math.PI / 2);
                if (kind === 'claw') {
                    add(new THREE.ConeGeometry(0.05, 0.38, 5), sx * gw * 0.38, 0.17, 0, 0, 0, -sx * 0.5);
                    add(new THREE.ConeGeometry(0.04, 0.22, 5), sx * gw * 0.3, -0.12, 0, 0, 0, sx * 2.6);
                }
            }
        }
    }
    function _pommel(g, kind, y, m, c, s) {
        if (kind === 'disc') _part(g, new THREE.CylinderGeometry(0.1 * s, 0.1 * s, 0.05, 12), m.guard, 0, y);
        else if (kind === 'spike') _part(g, new THREE.ConeGeometry(0.06 * s, 0.22, 5), m.guard, 0, y - 0.08, 0, Math.PI);
        else if (kind === 'gem') _part(g, new THREE.OctahedronGeometry(0.09 * s), _glow(c), 0, y);
        else if (kind === 'ring') _part(g, new THREE.TorusGeometry(0.075 * s, 0.02, 6, 12), m.guard, 0, y, 0, 0, Math.PI / 2);
        else _part(g, new THREE.SphereGeometry(0.08 * s, 10, 8), m.guard, 0, y);
    }
    // id: [comprimento, largura, perfil, curvatura, guarda, pomo]
    const BLADES = {
        sword_iron: [1.7, 0.1, 'str', 0, 'cross', 'ball'], sword_steel: [1.85, 0.09, 'kat', 0.12, 'disc', 'ring'],
        sword_knight: [1.95, 0.11, 'broad', 0, 'wing', 'gem'], sword_flame: [1.8, 0.11, 'wave', 0, 'claw', 'spike'],
        sword_shadow: [1.75, 0.1, 'jag', 0.05, 'curve', 'spike'], sword_crystal: [1.95, 0.12, 'jag', 0, 'claw', 'gem'],
        sword_rusty: [1.5, 0.1, 'cleav', 0, 'cross', 'ball'], sword_reinforced: [1.75, 0.12, 'broad', 0, 'disc', 'disc'],
        sword_elite_knight: [2.0, 0.1, 'str', 0, 'wing', 'disc'], sword_royal: [2.0, 0.065, 'rap', 0, 'cup', 'gem'],
        greatsword_iron: [2.35, 0.17, 'broad', 0, 'cross', 'ring'], greatsword_steel: [2.4, 0.15, 'str', 0, 'wing', 'disc'],
        greatsword_crystal: [2.5, 0.18, 'jag', 0, 'claw', 'gem'], explorer_short_sword: [1.35, 0.11, 'leaf', 0, 'curve', 'ring'],
        explorer_compass_blade: [1.7, 0.1, 'scim', 0.14, 'disc', 'gem'], defender_sword: [1.8, 0.12, 'leaf', 0, 'disc', 'ball'],
        defender_royal_greatsword: [2.4, 0.17, 'cleav', 0, 'wing', 'gem'],
        dagger_iron: [0.75, 0.06, 'str', 0, 'cross', 'ball'], dagger_hunter: [0.85, 0.065, 'kat', 0.18, 'disc', 'ring'],
        dagger_assassin: [0.9, 0.055, 'wave', 0, 'curve', 'spike'], dagger_elite: [0.8, 0.07, 'leaf', 0, 'wing', 'gem'],
        dagger_shadow: [0.85, 0.065, 'jag', 0.06, 'claw', 'spike'], dagger_phantom: [0.95, 0.04, 'rap', 0, 'cup', 'ring'],
        dagger_crystal: [0.8, 0.075, 'jag', 0, 'claw', 'gem'], explorer_dagger: [0.7, 0.07, 'scim', 0.16, 'disc', 'disc']
    };
    function _buildSwordMesh(def, c) {
        const m = _stdMats(c), g = new THREE.Group();
        const [len, w, prof, curve, guard, pom] = BLADES[def.id] || BLADES.sword_iron;
        const big = len > 2.2, hl = len < 1 ? 0.26 : big ? 0.55 : 0.4, t = big ? 0.07 : len < 1 ? 0.04 : 0.05;
        _part(g, _bladeGeo(len, w, t, prof, curve), m.blade, 0, 0.12);
        const ridge = _part(g, _bladeGeo(len * 0.82, w * 0.28, t * 1.6, 'str', curve * 0.7), new THREE.MeshStandardMaterial({ color: c.blade, metalness: 0.95, roughness: 0.12, emissive: c.emissive, emissiveIntensity: c.emi * 0.6 }), 0, 0.2);
        _guard(g, guard, 0.3 + w * 2.5, m, 0.1);
        _part(g, new THREE.CylinderGeometry(0.045, 0.05, hl, 8), m.hilt, 0, 0.1 - hl / 2);
        for (let i = 1; i <= 3; i++) _part(g, new THREE.TorusGeometry(0.053, 0.011, 6, 12), m.guard, 0, 0.1 - hl * i / 4, 0, Math.PI / 2);
        _pommel(g, pom, 0.1 - hl - 0.04, m, c, big ? 1.25 : 1);
        if (c.emi > 0) {
            const aura = _part(g, _bladeGeo(len, w * 1.15, t * 2.2, prof, curve), _glow(c, 0.3), 0, 0.12);
            aura.castShadow = false; g.userData.aura = aura;
        }
        return g;
    }
    function _buildDaggerMesh(def, c) { return _buildSwordMesh(def, c); }

    function _buildAxeMesh(def, c) {
        // Roteia para diferentes variações de machado baseado no estilo
        const style = (def.style || 'iron').toLowerCase();
        let group;
        switch (style) {
            case 'wood':
                group = _buildAxeWoodcutter(def, c);
                break;
            case 'medieval':
                group = _buildAxeMedieval(def, c);
                break;
            case 'berserker':
                group = _buildAxeBerserker(def, c);
                break;
            case 'flame':
            case 'inferno':
                group = _buildAxeFlame(def, c);
                break;
            case 'frost':
                group = _buildAxeFrost(def, c);
                break;
            case 'shadow':
                group = _buildAxeShadow(def, c);
                break;
            case 'crystal':
                group = _buildAxeCrystal(def, c);
                break;
            default:
                group = _buildAxeStandard(def, c);
                break;
        }
        // Lâmina apontando para a direita (espelha no eixo X)
        if (group) group.scale.x = -Math.abs(group.scale.x || 1);
        return group;
    }

    /** Machado padrão - base para todos os tipos */
    // Machado medieval de lâmina única em meia-lua (modelo de referência: cabo longo de madeira
    // enrolada em corda, cabeça de aço curva com gume externo e encaixe de ferro atrás)
    function _buildAxeMedieval(def, c) {
        const group = new THREE.Group();
        const woodTex = (() => {
            const cv = document.createElement('canvas'); cv.width = cv.height = 128;
            const g = cv.getContext('2d');
            g.fillStyle = '#7a4e25'; g.fillRect(0, 0, 128, 128);
            for (let i = 0; i < 120; i++) {
                g.strokeStyle = `rgba(${Math.random() < 0.5 ? '40,22,10' : '190,140,80'},${0.1 + Math.random() * 0.2})`;
                g.lineWidth = 0.6 + Math.random();
                const x = Math.random() * 128;
                g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (Math.random() - 0.5) * 8, 128); g.stroke();
            }
            const t = new THREE.CanvasTexture(cv);
            t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3);
            return t;
        })();
        const wood = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc89a66, roughness: 0.8, metalness: 0 });
        const cord = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.9, metalness: 0 });
        const steel = new THREE.MeshStandardMaterial({ color: 0xc4c8cf, roughness: 0.32, metalness: 0.5 });
        const iron = new THREE.MeshStandardMaterial({ color: 0x4a4d55, roughness: 0.5, metalness: 0.55 });

        // Cabo de madeira levemente afinado, do pomo ao encaixe
        const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.07, 2.9, 14), wood);
        haft.position.y = 0.0;
        haft.castShadow = true;
        group.add(haft);
        // Enrolamento de corda no punho (como na referência)
        for (let i = 0; i < 7; i++) {
            const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.014, 5, 12), cord);
            wrap.rotation.x = Math.PI / 2;
            wrap.position.y = -0.55 + i * 0.13;
            group.add(wrap);
        }
        // Pomo de ferro na base
        const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), iron);
        pommel.position.y = -1.48;
        group.add(pommel);
        // Encaixe (olhal) de ferro onde a lâmina é presa
        const socket = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.5, 0.16), iron);
        socket.position.set(0.07, 1.32, 0);
        socket.castShadow = true;
        group.add(socket);

        // Lâmina em meia-lua, de um lado só (gume externo convexo, costas junto ao encaixe)
        const bladeShape = new THREE.Shape();
        bladeShape.moveTo(-0.02, 1.62);
        bladeShape.quadraticCurveTo(-0.92, 1.78, -0.98, 1.16);   // gume externo (topo)
        bladeShape.quadraticCurveTo(-0.92, 0.74, -0.34, 0.66);   // ponta inferior
        bladeShape.quadraticCurveTo(-0.62, 1.02, -0.02, 1.08);   // costas côncavas até o encaixe
        bladeShape.closePath();
        const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
        const blade = new THREE.Mesh(bladeGeo, steel);
        blade.position.set(0, 0, -0.025);
        blade.castShadow = true;
        group.add(blade);
        // Gume afiado: faixa mais clara na borda externa
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.6, 0.02), new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.2, metalness: 0.4 }));
        edge.position.set(-0.93, 1.2, 0.05);
        edge.rotation.z = 0.35;
        group.add(edge);

        // Centraliza o modelo no cabo (como os demais machados)
        group.position.y = -0.1;
        return group;
    }

    function _buildAxeStandard(def, c) {
        const mats = _stdMats(c);
        const group = new THREE.Group();

        // ===== CABO (handle) =====
        const handleGeo = new THREE.CylinderGeometry(0.055, 0.07, 2.6, 16);
        const handle = new THREE.Mesh(handleGeo, mats.hilt);
        handle.position.y = 0.1;
        handle.castShadow = true;
        handle.receiveShadow = true;
        group.add(handle);

        // Anéis de reforço no cabo
        const addRing = (y, radius = 0.078) => {
            const ring = new THREE.Mesh(
                new THREE.TorusGeometry(radius, 0.012, 10, 24),
                mats.guard
            );
            ring.rotation.x = Math.PI / 2;
            ring.position.y = y;
            ring.castShadow = true;
            group.add(ring);
        };
        addRing(1.15);
        addRing(0.95);
        addRing(-0.95);
        addRing(-1.15);

        // Empunhadura de couro
        const gripGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.55, 16);
        const grip = new THREE.Mesh(gripGeo, mats.hilt);
        grip.position.y = -0.55;
        grip.castShadow = true;
        group.add(grip);

        // Topo do cabo
        const topCap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.065, 0.12, 12),
            mats.hilt
        );
        topCap.position.y = 1.38;
        topCap.castShadow = true;
        group.add(topCap);

        // ===== LÂMINA (blade) =====
        const bladeShape = new THREE.Shape();
        bladeShape.moveTo(0, 0);
        bladeShape.lineTo(0.08, -0.18);
        bladeShape.lineTo(0.85, -0.15);
        bladeShape.lineTo(1.0, 0.08);
        bladeShape.lineTo(0.85, 0.31);
        bladeShape.lineTo(0.08, 0.28);
        bladeShape.closePath();

        const extrudeSettings = {
            steps: 1,
            depth: 0.09,
            bevelEnabled: true,
            bevelThickness: 0.018,
            bevelSize: 0.015,
            bevelSegments: 3,
        };

        const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, extrudeSettings);
        bladeGeo.center();

        const blade = new THREE.Mesh(bladeGeo, mats.blade);
        blade.position.set(0.38, 1.25, 0);
        blade.castShadow = true;
        blade.receiveShadow = true;
        group.add(blade);

        // Fio da lâmina (borda afiada)
        const edgeShape = new THREE.Shape();
        edgeShape.moveTo(0, 0);
        edgeShape.lineTo(0.03, -0.16);
        edgeShape.lineTo(0.9, -0.13);
        edgeShape.lineTo(0.95, 0.08);
        edgeShape.lineTo(0.9, 0.29);
        edgeShape.lineTo(0.03, 0.26);
        edgeShape.closePath();

        const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, {
            depth: 0.012,
            bevelEnabled: false,
        });
        edgeGeo.center();

        const edge = new THREE.Mesh(edgeGeo, mats.blade);
        edge.position.set(0.52, 1.25, 0);
        edge.castShadow = true;
        group.add(edge);

        // ===== SOCKET (onde cabo entra na lâmina) =====
        const socket = new THREE.Mesh(
            new THREE.BoxGeometry(0.16, 0.28, 0.14),
            mats.guard
        );
        socket.position.set(0.02, 1.28, 0);
        socket.castShadow = true;
        group.add(socket);

        // Anel de reforço do socket
        const socketRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.095, 0.018, 10, 20),
            mats.blade
        );
        socketRing.rotation.x = Math.PI / 2;
        socketRing.position.set(0.02, 1.28, 0);
        group.add(socketRing);

        // ===== PONTA DO CABO (butt) =====
        const butt = new THREE.Mesh(
            new THREE.SphereGeometry(0.08, 12, 10),
            mats.guard
        );
        butt.position.y = -1.25;
        butt.scale.set(1, 0.7, 1);
        butt.castShadow = true;
        group.add(butt);

        // ===== STUDS DECORATIVOS =====
        const addStud = (y, angle) => {
            const stud = new THREE.Mesh(
                new THREE.SphereGeometry(0.018, 8, 6),
                mats.blade
            );
            stud.position.set(
                Math.cos(angle) * 0.068,
                y,
                Math.sin(angle) * 0.068
            );
            group.add(stud);
        };
        for (let i = 0; i < 6; i++) {
            addStud(-0.4, (i / 6) * Math.PI * 2);
            addStud(-0.7, (i / 6) * Math.PI * 2 + 0.3);
        }

        // Aura de efeito especial (se houver)
        if (c.emi > 0) {
            const aura = new THREE.Mesh(
                new THREE.BoxGeometry(0.6, 0.4, 0.15),
                new THREE.MeshStandardMaterial({
                    color: c.emissive, emissive: c.emissive, emissiveIntensity: 0.7,
                    transparent: true, opacity: 0.3, depthWrite: false
                })
            );
            aura.position.set(0.38, 1.25, 0);
            group.add(aura);
        }
        return group;
    }

    /** Machado de Lenhador - maior, mais rústico */
    function _buildAxeWoodcutter(def, c) {
        const mats = _stdMats(c);
        const group = new THREE.Group();

        const handleGeo = new THREE.CylinderGeometry(0.048, 0.065, 2.8, 14);
        const handle = new THREE.Mesh(handleGeo, mats.hilt);
        handle.position.y = 0.05;
        handle.castShadow = true;
        group.add(handle);

        // Lâmina maior e mais larga
        const bladeShape = new THREE.Shape();
        bladeShape.moveTo(0, 0);
        bladeShape.lineTo(0.10, -0.22);
        bladeShape.lineTo(0.95, -0.18);
        bladeShape.lineTo(1.1, 0.10);
        bladeShape.lineTo(0.95, 0.38);
        bladeShape.lineTo(0.10, 0.34);
        bladeShape.closePath();

        const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
            steps: 1, depth: 0.11, bevelEnabled: true,
            bevelThickness: 0.02, bevelSize: 0.018, bevelSegments: 3,
        });
        bladeGeo.center();

        const blade = new THREE.Mesh(bladeGeo, mats.blade);
        blade.position.set(0.35, 1.3, 0);
        blade.castShadow = true;
        group.add(blade);

        // Fio mais grosso
        const edgeShape = new THREE.Shape();
        edgeShape.moveTo(0, 0);
        edgeShape.lineTo(0.05, -0.20);
        edgeShape.lineTo(0.92, -0.16);
        edgeShape.lineTo(1.05, 0.10);
        edgeShape.lineTo(0.92, 0.36);
        edgeShape.lineTo(0.05, 0.32);
        edgeShape.closePath();

        const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, {
            depth: 0.015, bevelEnabled: false,
        });
        edgeGeo.center();

        const edge = new THREE.Mesh(edgeGeo, mats.blade);
        edge.position.set(0.48, 1.3, 0);
        group.add(edge);

        // Socket maior
        const socket = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.32, 0.15),
            mats.guard
        );
        socket.position.set(0.0, 1.32, 0);
        group.add(socket);

        const butt = new THREE.Mesh(
            new THREE.SphereGeometry(0.09, 10, 8),
            mats.guard
        );
        butt.position.y = -1.3;
        butt.scale.set(1, 0.65, 1);
        group.add(butt);

        if (c.emi > 0) {
            const aura = new THREE.Mesh(
                new THREE.BoxGeometry(0.7, 0.5, 0.18),
                new THREE.MeshStandardMaterial({
                    color: c.emissive, emissive: c.emissive, emissiveIntensity: 0.6,
                    transparent: true, opacity: 0.25, depthWrite: false
                })
            );
            aura.position.set(0.35, 1.3, 0);
            group.add(aura);
        }
        return group;
    }

    /** Machado do Berserker - mais agressivo, espinhos */
    function _buildAxeBerserker(def, c) {
        const mats = _stdMats(c);
        const group = new THREE.Group();

        const handleGeo = new THREE.CylinderGeometry(0.06, 0.075, 2.5, 18);
        const handle = new THREE.Mesh(handleGeo, mats.hilt);
        handle.position.y = 0.15;
        handle.castShadow = true;
        group.add(handle);

        // Anéis mais numerosos
        const addRing = (y, radius = 0.085) => {
            const ring = new THREE.Mesh(
                new THREE.TorusGeometry(radius, 0.015, 10, 24),
                mats.guard
            );
            ring.rotation.x = Math.PI / 2;
            ring.position.y = y;
            group.add(ring);
        };
        addRing(1.1);
        addRing(0.8);
        addRing(0.5);
        addRing(-0.5);
        addRing(-0.8);
        addRing(-1.1);

        // Lâmina mais agressiva com picos
        const bladeShape = new THREE.Shape();
        bladeShape.moveTo(0, 0);
        bladeShape.lineTo(0.06, -0.20);
        bladeShape.lineTo(0.88, -0.16);
        bladeShape.lineTo(1.05, 0.08);
        bladeShape.lineTo(0.88, 0.32);
        bladeShape.lineTo(0.06, 0.28);
        bladeShape.closePath();

        const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
            steps: 1, depth: 0.1, bevelEnabled: true,
            bevelThickness: 0.02, bevelSize: 0.016, bevelSegments: 4,
        });
        bladeGeo.center();

        const blade = new THREE.Mesh(bladeGeo, mats.blade);
        blade.position.set(0.4, 1.25, 0);
        blade.castShadow = true;
        group.add(blade);

        // Espinhos na lâmina
        for (let i = 0; i < 4; i++) {
            const spike = new THREE.Mesh(
                new THREE.ConeGeometry(0.04, 0.12, 5),
                mats.guard
            );
            spike.position.set(0.3 + i * 0.15, 1.6, 0);
            spike.rotation.z = Math.PI / 2;
            group.add(spike);
        }

        const grip = new THREE.Mesh(
            new THREE.CylinderGeometry(0.075, 0.075, 0.6, 18),
            mats.hilt
        );
        grip.position.y = -0.5;
        group.add(grip);

        const butt = new THREE.Mesh(
            new THREE.SphereGeometry(0.085, 12, 10),
            mats.guard
        );
        butt.position.y = -1.3;
        butt.scale.set(1, 0.8, 1);
        group.add(butt);

        if (c.emi > 0) {
            const aura = new THREE.Mesh(
                new THREE.BoxGeometry(0.65, 0.45, 0.16),
                new THREE.MeshStandardMaterial({
                    color: c.emissive, emissive: c.emissive, emissiveIntensity: 0.8,
                    transparent: true, opacity: 0.35, depthWrite: false
                })
            );
            aura.position.set(0.4, 1.25, 0);
            group.add(aura);
        }
        return group;
    }

    /** Machado Flamejante - com efeito de chamas */
    function _buildAxeFlame(def, c) {
        const baseAxe = _buildAxeStandard(def, c);
        
        // Adiciona cilindros flutuantes para simular chamas
        const flameColors = [0xff6600, 0xff8800, 0xffaa00];
        for (let i = 0; i < 3; i++) {
            const flame = new THREE.Mesh(
                new THREE.ConeGeometry(0.08 - i * 0.02, 0.25 + i * 0.1, 6),
                new THREE.MeshStandardMaterial({
                    color: flameColors[i],
                    emissive: flameColors[i],
                    emissiveIntensity: 0.8 - i * 0.2,
                    transparent: true,
                    opacity: 0.7 - i * 0.2
                })
            );
            flame.position.set(0.38 + i * 0.08, 1.25 + i * 0.05, Math.sin(i) * 0.1);
            flame.castShadow = true;
            baseAxe.add(flame);
        }
        
        return baseAxe;
    }

    /** Machado de Gelo - com cristais de gelo */
    function _buildAxeFrost(def, c) {
        const baseAxe = _buildAxeStandard(def, c);
        
        // Cristais de gelo ao redor
        const crystalGeo = new THREE.IcosahedronGeometry(0.06, 2);
        const crystalMat = new THREE.MeshStandardMaterial({
            color: 0x88ccff,
            emissive: 0x4488ff,
            emissiveIntensity: 0.4,
            metalness: 0.6,
            roughness: 0.2
        });
        
        for (let i = 0; i < 4; i++) {
            const crystal = new THREE.Mesh(crystalGeo, crystalMat);
            const angle = (i / 4) * Math.PI * 2;
            crystal.position.set(
                0.38 + Math.cos(angle) * 0.15,
                1.25 + (i % 2) * 0.1,
                Math.sin(angle) * 0.15
            );
            crystal.castShadow = true;
            baseAxe.add(crystal);
        }
        
        return baseAxe;
    }

    /** Machado das Sombras - aspecto sombrio */
    function _buildAxeShadow(def, c) {
        const baseAxe = _buildAxeStandard(def, c);
        
        // Aura sombria
        const shadowAura = new THREE.Mesh(
            new THREE.BoxGeometry(0.65, 0.45, 0.2),
            new THREE.MeshStandardMaterial({
                color: 0x2a1a2a,
                emissive: 0x4a2a4a,
                emissiveIntensity: 0.5,
                transparent: true,
                opacity: 0.4,
                depthWrite: false
            })
        );
        shadowAura.position.set(0.38, 1.25, 0);
        baseAxe.add(shadowAura);
        
        return baseAxe;
    }

    /** Machado de Cristal - aspecto cristalino */
    function _buildAxeCrystal(def, c) {
        const mats = _stdMats(c);
        const group = new THREE.Group();

        const handleGeo = new THREE.CylinderGeometry(0.055, 0.07, 2.6, 16);
        const handle = new THREE.Mesh(handleGeo, mats.hilt);
        handle.position.y = 0.1;
        group.add(handle);

        // Lâmina cristalina
        const bladeShape = new THREE.Shape();
        bladeShape.moveTo(0, 0);
        bladeShape.lineTo(0.08, -0.18);
        bladeShape.lineTo(0.85, -0.15);
        bladeShape.lineTo(1.0, 0.08);
        bladeShape.lineTo(0.85, 0.31);
        bladeShape.lineTo(0.08, 0.28);
        bladeShape.closePath();

        const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
            steps: 1, depth: 0.09, bevelEnabled: true,
            bevelThickness: 0.018, bevelSize: 0.015, bevelSegments: 3,
        });
        bladeGeo.center();

        const crystalMat = new THREE.MeshStandardMaterial({
            color: 0xaaffff,
            emissive: 0x55ddff,
            emissiveIntensity: 0.6,
            metalness: 0.4,
            roughness: 0.1,
            transparent: true,
            opacity: 0.9
        });

        const blade = new THREE.Mesh(bladeGeo, crystalMat);
        blade.position.set(0.38, 1.25, 0);
        blade.castShadow = true;
        group.add(blade);

        // Socket metálico
        const socket = new THREE.Mesh(
            new THREE.BoxGeometry(0.16, 0.28, 0.14),
            mats.guard
        );
        socket.position.set(0.02, 1.28, 0);
        group.add(socket);

        const socketRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.095, 0.018, 10, 20),
            mats.guard
        );
        socketRing.rotation.x = Math.PI / 2;
        socketRing.position.set(0.02, 1.28, 0);
        group.add(socketRing);

        const butt = new THREE.Mesh(
            new THREE.SphereGeometry(0.08, 12, 10),
            mats.guard
        );
        butt.position.y = -1.25;
        butt.scale.set(1, 0.7, 1);
        group.add(butt);

        // Cristais decorativos
        const crystalGeo = new THREE.OctahedronGeometry(0.04, 1);
        for (let i = 0; i < 5; i++) {
            const crystal = new THREE.Mesh(crystalGeo, crystalMat);
            const angle = (i / 5) * Math.PI * 2;
            crystal.position.set(
                0.38 + Math.cos(angle) * 0.2,
                1.25,
                Math.sin(angle) * 0.2
            );
            group.add(crystal);
        }

        return group;
    }

    const HEADS = { hammer_training: 'mallet', hammer_iron: 'block', hammer_steel: 'war', hammer_reinforced: 'maul', hammer_thunder: 'thunder', hammer_titan: 'titan', defender_war_hammer: 'bastion',
        mace_iron: 'ball', mace_spiked: 'spiked', mace_heavy: 'flange', mace_guardian: 'plate', mace_enchanted: 'orb', mace_crystal: 'crystal', defender_mace: 'flange',
        spear_wooden: 'wood', spear_iron: 'iron', spear_steel: 'steel', spear_elite: 'elite', spear_crystal: 'crystal', spear_dragon: 'dragon', explorer_hunter_spear: 'hunter' };
    function _haft(g, from, to, r, m) {
        _part(g, new THREE.CylinderGeometry(r, r * 1.2, to - from, 8), m.hilt, 0, (from + to) / 2);
        for (const y of [from + 0.15, (from + to) / 2, to - 0.12]) _part(g, new THREE.TorusGeometry(r * 1.25, 0.012, 6, 10), m.guard, 0, y, 0, Math.PI / 2);
    }
    function _buildHammerMesh(def, c) {
        const m = _stdMats(c), g = new THREE.Group(), H = 1.2, k = HEADS[def.id] || 'block', B = THREE.BoxGeometry, glow = _glow(c);
        _haft(g, -0.3, 1.1, 0.05, m);
        const hd = new THREE.Group(); hd.position.y = H; g.add(hd);
        const cyl = (r, l, mat, x = 0) => _part(hd, new THREE.CylinderGeometry(r, r, l, 14), mat, x, 0, 0, 0, 0, Math.PI / 2);
        if (k === 'mallet') { cyl(0.2, 0.5, m.hilt); for (const x of [-0.17, 0.17]) _part(hd, new THREE.TorusGeometry(0.205, 0.025, 6, 14), m.guard, x, 0, 0, 0, Math.PI / 2); }
        else if (k === 'block') { _part(hd, new B(0.5, 0.34, 0.34), m.blade); for (const x of [-0.27, 0.27]) _part(hd, new B(0.08, 0.4, 0.4), m.guard, x); _spike(hd, m.guard, new _V(0, 1, 0), 0.17, 0.06, 0.2); }
        else if (k === 'war') { _part(hd, new B(0.3, 0.3, 0.36), m.blade); cyl(0.2, 0.08, m.guard, 0.2); _spike(hd, m.blade, new _V(-1, 0, 0), 0.15, 0.07, 0.4, 4); _spike(hd, m.guard, new _V(0, 1, 0), 0.15, 0.06, 0.3, 4); }
        else if (k === 'maul') { _part(hd, new B(0.64, 0.38, 0.38), m.blade); for (const y of [-0.12, 0.12]) _part(hd, new B(0.66, 0.05, 0.4), m.guard, 0, y); for (const x of [-0.24, 0.24]) for (const z of [-0.2, 0.2]) _part(hd, new THREE.SphereGeometry(0.04, 6, 5), m.guard, x, 0, z); }
        else if (k === 'thunder') { cyl(0.2, 0.6, m.blade); for (const sx of [-1, 1]) _spike(hd, glow, new _V(sx, 0, 0), 0.3, 0.12, 0.22, 6); for (let i = 0; i < 3; i++) _part(hd, new B(0.05, 0.14, 0.02), glow, 0.08 * (i % 2 ? 1 : -1), 0.12 - i * 0.12, 0.21, 0, 0, i % 2 ? 0.6 : -0.6); _spike(hd, glow, new _V(0, 1, 0), 0.2, 0.05, 0.45, 4); }
        else if (k === 'titan') { _part(hd, new B(0.85, 0.5, 0.5), m.blade); for (const y of [-0.3, 0.3]) _part(hd, new B(0.95, 0.12, 0.58), m.guard, 0, y); for (const sx of [-1, 1]) _spike(hd, m.guard, new _V(sx, 0, 0), 0.43, 0.14, 0.3, 4); _part(hd, new THREE.OctahedronGeometry(0.1), glow, 0, 0, 0.27); }
        else { for (const x of [-0.26, 0.26]) cyl(0.27, 0.1, m.guard, x); cyl(0.2, 0.42, m.blade); _part(hd, new THREE.TorusGeometry(0.27, 0.025, 6, 16), glow, 0.3, 0, 0, 0, Math.PI / 2); _spike(hd, m.blade, new _V(0, 1, 0), 0.2, 0.07, 0.3); }
        return g;
    }
    function _buildMaceMesh(def, c) {
        const m = _stdMats(c), g = new THREE.Group(), H = 1.1, k = HEADS[def.id] || 'ball', glow = _glow(c);
        _haft(g, -0.3, 1.0, 0.04, m);
        const hd = new THREE.Group(); hd.position.y = H; g.add(hd);
        const ball = (r, mat) => _part(hd, new THREE.SphereGeometry(r, 12, 10), mat);
        if (k === 'ball') { ball(0.2, m.blade); _part(hd, new THREE.TorusGeometry(0.2, 0.03, 6, 14), m.guard, 0, 0, 0, Math.PI / 2); _spike(hd, m.guard, new _V(0, 1, 0), 0.19, 0.05, 0.14); }
        else if (k === 'spiked') { ball(0.18, m.blade); for (const d of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 0.7, 1], [-1, 0.7, 1], [1, 0.7, -1], [-1, 0.7, -1]]) _spike(hd, m.guard, new _V(...d), 0.16, 0.05, 0.22, 4); }
        else if (k === 'flange') { _part(hd, new THREE.CylinderGeometry(0.1, 0.1, 0.4, 8), m.blade); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; _part(hd, new THREE.BoxGeometry(0.04, 0.34, 0.2), m.guard, Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15, 0, -a); } _spike(hd, m.blade, new _V(0, 1, 0), 0.2, 0.07, 0.2); }
        else if (k === 'plate') { _part(hd, new THREE.CylinderGeometry(0.3, 0.3, 0.09, 14), m.blade); _part(hd, new THREE.TorusGeometry(0.3, 0.03, 6, 18), m.guard, 0, 0, 0, Math.PI / 2); _part(hd, new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), glow, 0, 0.04); _spike(hd, m.guard, new _V(0, 1, 0), 0.16, 0.05, 0.2); }
        else if (k === 'orb') { ball(0.15, glow).position.y = 0.12; _part(hd, new THREE.TorusGeometry(0.2, 0.02, 6, 16), m.guard, 0, 0.12, 0, Math.PI / 2.4, 0.4); for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; _part(hd, new THREE.BoxGeometry(0.04, 0.34, 0.04), m.guard, Math.cos(a) * 0.13, 0.1, Math.sin(a) * 0.13, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); } }
        else { _part(hd, new THREE.OctahedronGeometry(0.2), glow, 0, 0.1).scale.y = 1.6; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; _spike(hd, m.blade, new _V(Math.cos(a), -0.4, Math.sin(a)), 0.12, 0.05, 0.22, 4); } }
        return g;
    }
    function _buildSpearMesh(def, c) {
        const m = _stdMats(c), g = new THREE.Group(), k = HEADS[def.id] || 'iron', glow = _glow(c), T = 1.75;
        _part(g, new THREE.CylinderGeometry(0.028, 0.034, T + 0.55, 8), m.hilt, 0, (T - 0.55) / 2);
        _part(g, new THREE.TorusGeometry(0.04, 0.012, 6, 10), m.guard, 0, 0.9, 0, Math.PI / 2);
        _part(g, new THREE.ConeGeometry(0.04, 0.16, 6), m.guard, 0, -0.63, 0, Math.PI);
        const blade = (len, w, prof, y = T) => _part(g, _bladeGeo(len, w, 0.04, prof, 0), m.blade, 0, y);
        const socket = (r = 0.05) => _part(g, new THREE.CylinderGeometry(r * 0.8, r, 0.18, 8), m.guard, 0, T - 0.02);
        if (k === 'wood') { _part(g, new THREE.ConeGeometry(0.04, 0.45, 6), m.hilt, 0, T + 0.2); for (const y of [T - 0.05, T - 0.12]) _part(g, new THREE.TorusGeometry(0.04, 0.012, 6, 8), m.guard, 0, y, 0, Math.PI / 2); }
        else if (k === 'iron') { socket(); blade(0.5, 0.09, 'leaf'); }
        else if (k === 'steel') { socket(); blade(0.62, 0.1, 'broad'); _part(g, new THREE.BoxGeometry(0.3, 0.04, 0.06), m.guard, 0, T + 0.02); }
        else if (k === 'elite') { socket(0.055); blade(0.8, 0.065, 'rap'); _part(g, new THREE.CylinderGeometry(0.06, 0.02, 0.35, 8), glow, 0, T - 0.2); _part(g, new THREE.TorusGeometry(0.06, 0.015, 6, 10), m.guard, 0, T, 0, Math.PI / 2); }
        else if (k === 'crystal') { socket(); _part(g, new THREE.OctahedronGeometry(0.12), glow, 0, T + 0.25).scale.y = 2.6; for (const sx of [-1, 1]) _spike(g, glow, new _V(sx, 1.4, 0), 0.0, 0.03, 0.2, 4).position.set(sx * 0.07, T + 0.08, 0); }
        else if (k === 'dragon') { socket(0.06); blade(0.62, 0.08, 'jag'); for (const sx of [-1, 1]) { _spike(g, m.guard, new _V(sx * 0.9, 1, 0), 0, 0.045, 0.4).position.set(sx * 0.1, T + 0.02, 0); _spike(g, glow, new _V(sx, 0.2, 0), 0, 0.03, 0.2, 4).position.set(sx * 0.1, T - 0.1, 0); } }
        else { socket(); blade(0.45, 0.08, 'leaf'); for (const sx of [-1, 1]) _spike(g, m.blade, new _V(sx, -0.8, 0), 0, 0.035, 0.2, 4).position.set(sx * 0.06, T + 0.2, 0); }
        return g;
    }

    function createWeaponMesh(defOrId) {
        const def = typeof defOrId === 'string' ? getWeaponById(defOrId) : (defOrId || getWeaponById('sword_iron'));
        const c = _mats(def.style || 'iron');
        let group;

        switch (def.category) {
            case 'axe':
                group = _buildAxeMesh(def, c);
                break;
            case 'hammer':
                group = _buildHammerMesh(def, c);
                break;
            case 'mace':
                group = _buildMaceMesh(def, c);
                break;
            case 'spear':
                group = _buildSpearMesh(def, c);
                break;
            case 'dagger':
                group = _buildDaggerMesh(def, c);
                break;
            case 'greatsword':
            case 'sword':
            case 'magical':
            default:
                group = _buildSwordMesh(def, c);
                break;
        }

        group.name = 'weapon_' + def.id;
        group.userData.weaponId = def.id;
        group.userData.weaponDef = def;
        return group;
    }

    /**
     * Equipa arma no jogador (troca mesh + stats).
     */
    function applyWeaponToPlayer(player, weaponId) {
        if (!player || typeof THREE === 'undefined') return null;
        const def = getWeaponById(weaponId);
        if (!def) return null;

        if (player.sword) {
            if (player.sword.parent) player.sword.parent.remove(player.sword);
            player.sword.traverse(o => {
                if (o.geometry) o.geometry.dispose();
                if (o.material) {
                    if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
                    else o.material.dispose();
                }
            });
        }

        const mesh = createWeaponMesh(def);
        const cat = WEAPON_CATEGORIES[def.category] || WEAPON_CATEGORIES.sword;
        const hold = cat.hold || WEAPON_CATEGORIES.sword.hold;

        mesh.position.set(hold.pos[0], hold.pos[1], hold.pos[2]);
        mesh.rotation.x = hold.rot[0];
        mesh.rotation.y = hold.rot[1] || 0;
        mesh.rotation.z = hold.rot[2];
        if (hold.scale && hold.scale !== 1) {
            mesh.scale.setScalar(hold.scale);
        }

        if (player.rightArm) player.rightArm.add(mesh);
        player.sword = mesh;
        player.weaponId = def.id;
        player.baseDamage = def.damage;
        player.attackRange = def.range != null ? def.range : (cat.defaultRange || 3.6);
        player.attackDuration = def.attackDuration != null ? def.attackDuration : (cat.defaultDuration || 0.38);

        if (player.usesStaff || player.skinId === 'mago') {
            mesh.visible = false;
            mesh.traverse(o => { if (o.isMesh) o.visible = false; });
        }

        return def;
    }

    /** Itens de arma para a loja do ferreiro (exceto a básica grátis) */
    function getShopWeapons() {
        return WEAPON_CATALOG.filter(w => w.price > 0).map(w => {
            const cat = WEAPON_CATEGORIES[w.category] || WEAPON_CATEGORIES.sword;
            return {
                id: w.id,
                name: w.name,
                desc: w.desc,
                icon: w.icon || cat.icon || 'fa-khanda',
                price: w.price,
                type: 'weapon',
                weaponId: w.id,
                damage: w.damage,
                range: w.range,
                attackDuration: w.attackDuration,
                rarity: w.rarity,
                rarityColor: RARITY_COLOR[w.rarity] || '#94a3b8',
                category: w.category,
                categoryLabel: cat.label
            };
        });
    }

    global.WEAPON_CATALOG = WEAPON_CATALOG;
    global.getWeaponById = getWeaponById;
    global.createWeaponMesh = createWeaponMesh;
    global.applyWeaponToPlayer = applyWeaponToPlayer;
    global.getShopWeapons = getShopWeapons;
    global.WEAPON_RARITY_COLOR = RARITY_COLOR;
    global.WEAPON_CATEGORIES = WEAPON_CATEGORIES;

})(typeof window !== 'undefined' ? window : globalThis);
