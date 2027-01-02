/**
 * castelo.js — Interior do Keep (torre multi-andares)
 * Refeito do zero: SEM escadas. Transição entre andares só por teleporte nas portas.
 *
 * Estrutura:
 *   1º — Grande Salão + Trono
 *   2º — Tesouraria
 *   3º — Biblioteca
 *   4º — Arsenal
 *   5º — Sala Mágica
 *   6º — Boss Final (Sala do Rei)
 *
 * API:
 *   WorldCastleInterior(scene, options)
 *   build(onProgress), getTerrainHeight(x,z), update(time), dispose()
 *   getExitDoorPoint(), getInteriorSpawns(), getEntrySpawn()
 *   getTeleportDoors()  — portas ativas do andar atual
 *
 * Teleporte (colisão):
 *   Colliders type: 'teleport' (só do andar atual em world.colliders).
 *   O jogo deve, ao detectar colisão:
 *     player.position.set(door.targetX, door.targetY, door.targetZ)
 *   update() sincroniza _playerFloor pela altura Y e refresca colliders.
 */
(function (global) {
    'use strict';

    // Altura base de cada andar (centro do piso)
    // Paredes mais altas: FLOOR_H maior e espaçamento entre andares ajustado
    const F = { 1: 0.15, 2: 10.5, 3: 21.0, 4: 31.5, 5: 42.0, 6: 52.5 };
    const FLOOR_H = 9.5;

    const DEFAULTS = {
        mapSize: 60,
        bound: 30,
        waterLevel: -10,
        hallW: 14,
        hallD: 16,
        wallH: F[6] + FLOOR_H
    };

    class WorldCastleInterior {
        constructor(scene, options) {
            if (!scene) throw new Error('[WorldCastleInterior] scene obrigatória');
            this.scene = scene;
            this.cfg = Object.assign({}, DEFAULTS, options || {});
            this.colliders = [];
            this.collectibles = [];
            this.chests = [];
            this.boats = [];
            this.terrainMesh = null;
            this.waterMesh = null;
            this._instanced = [];
            this._groups = [];
            this._embers = [];
            this._anim = [];
            this._mats = null;
            this._geos = null;
            this._updSkip = 0;
            this._built = false;
            this._playerFloor = 1;

            // Colliders de objetos por andar + paredes + portas
            this._objColliders = [];
            this._doorColliders = [];
            this._wallColliders = []; // paredes de qualquer andar (filtradas por floor)

            // Carregamento sob demanda: só o andar ativo existe na cena
            this._loadedFloors = {};
            this._loadingFloor = null;
            this._activeFloor = 1;
        }

        /**
         * Altura do chão no andar atual (sincronizado via Y do jogador).
         */
        getTerrainHeight(x, z) {
            const hw = this.cfg.hallW;
            const hd = this.cfg.hallD;

            if (Math.abs(x) <= hw + 1.5 && Math.abs(z) <= hd + 1.5) {
                const fy = F[this._playerFloor] || F[1];
                // Topo do piso (slab 0.35 centrado em fy-0.05 → topo ≈ fy+0.125)
                const floorTop = fy + 0.14;
                // 1º — plataforma do trono
                if (this._playerFloor === 1 && z < -11 && Math.abs(x) < 6) {
                    return floorTop + 0.7;
                }
                // 6º — plataforma circular + degraus + trono (sólidos)
                if (this._playerFloor === 6) {
                    if (Math.abs(x) < 2.0 && z > -7.2 && z < -4.8) return floorTop + 1.75;
                    if (Math.abs(x) < 2.4 && z > -7.4 && z < -4.2) return floorTop + 1.55;
                    if (Math.abs(x) < 3.0 && z > -7.6 && z < -3.6) return floorTop + 1.15;
                    if (Math.abs(x) < 3.8 && z > -7.8 && z < -2.8) return floorTop + 0.7;
                    if (x * x + z * z < 9.0 * 9.0) return floorTop + 0.40;
                }
                return floorTop;
            }
            return F[1];
        }

        _floorFromY(y) {
            if (y >= F[6] - 0.8) return 6;
            if (y >= F[5] - 0.8) return 5;
            if (y >= F[4] - 0.8) return 4;
            if (y >= F[3] - 0.8) return 3;
            if (y >= F[2] - 0.8) return 2;
            return 1;
        }

        async build(onProgress) {
            const progress = async (pct, msg) => {
                if (typeof onProgress === 'function') await onProgress(pct, msg);
            };
            this._initSharedAssets();

            // Só o 1º andar no carregamento inicial (evita travar tudo de uma vez)
            await progress(20, '1º andar — Grande Salão...');
            await this.ensureFloor(1, progress);

            await progress(85, 'Atmosfera...');
            this._setupAtmosphere();

            this._playerFloor = 1;
            this._refreshColliders();
            this._built = true;
            await progress(100, 'Torre do castelo pronta');
        }

        isFloorLoaded(level) {
            return !!this._loadedFloors[level];
        }

        /**
         * Constrói um andar sob demanda (com yields para não travar a UI).
         * Idempotente: se já carregado, retorna imediato.
         */
        async ensureFloor(level, onProgress) {
            const lv = Math.max(1, Math.min(6, level | 0));
            if (this._loadedFloors[lv]) return true;
            if (this._loadingFloor === lv) {
                while (this._loadingFloor === lv) {
                    await new Promise(r => setTimeout(r, 40));
                }
                return !!this._loadedFloors[lv];
            }

            this._loadingFloor = lv;
            const progress = async (pct, msg) => {
                if (typeof onProgress === 'function') await onProgress(pct, msg);
                else await new Promise(r => setTimeout(r, 0));
            };

            const label = this.getFloorName(lv);

            try {
                await progress(15, 'Preparando ' + label + '...');
                await new Promise(r => setTimeout(r, 30));

                await progress(40, 'Estrutura — ' + label + '...');
                this._buildFloorShell(lv, F[lv]);
                await new Promise(r => setTimeout(r, 20));

                await progress(70, 'Decorando ' + label + '...');
                if (lv === 1) this._buildHallAndThrone();
                else if (lv === 2) this._buildTreasury(F[2]);
                else if (lv === 3) this._buildLibrary(F[3]);
                else if (lv === 4) this._buildArmory(F[4]);
                else if (lv === 5) this._buildMagicRoom(F[5]);
                else if (lv === 6) this._buildBossRoom(F[6]);
                await new Promise(r => setTimeout(r, 20));

                this._loadedFloors[lv] = true;
                await progress(100, label + ' pronto');
                return true;
            } finally {
                this._loadingFloor = null;
            }
        }

        /**
         * Ativa apenas um andar: carrega o destino e descarrega todos os outros.
         * Assim só existe geometria do andar em que o jogador está.
         */
        async activateFloor(level, onProgress) {
            const lv = Math.max(1, Math.min(6, level | 0));
            const progress = async (pct, msg) => {
                if (typeof onProgress === 'function') await onProgress(pct, msg);
            };

            await progress(10, 'Carregando ' + this.getFloorName(lv) + '...');
            await this.ensureFloor(lv, progress);

            // Desativa / remove todos os outros andares
            for (let f = 1; f <= 6; f++) {
                if (f !== lv && this._loadedFloors[f]) {
                    await progress(85, 'Liberando ' + this.getFloorName(f) + '...');
                    this.unloadFloor(f);
                    await new Promise(r => setTimeout(r, 10));
                }
            }

            this._playerFloor = lv;
            this._activeFloor = lv;
            this._refreshColliders();
            await progress(100, this.getFloorName(lv) + ' ativo');
            return true;
        }

        /**
         * Remove da cena toda a geometria/colliders/animações de um andar.
         */
        unloadFloor(level) {
            const lv = level | 0;
            if (!this._loadedFloors[lv]) return;

            const disposeMesh = (obj) => {
                if (!obj) return;
                if (obj.geometry && obj.geometry !== this._geos?.box
                    && obj.geometry !== this._geos?.sphere
                    && obj.geometry !== this._geos?.cyl
                    && obj.geometry !== this._geos?.cone
                    && obj.geometry !== this._geos?.plane) {
                    try { obj.geometry.dispose(); } catch (e) {}
                }
                // Materiais compartilhados (_mats) NÃO são disposed aqui
            };

            // Remove grupos deste andar
            const keep = [];
            for (let i = 0; i < this._groups.length; i++) {
                const g = this._groups[i];
                const fl = g && g.userData ? g.userData.floor : null;
                if (fl === lv) {
                    this.scene.remove(g);
                    if (g.traverse) {
                        g.traverse((obj) => {
                            if (obj.isMesh) disposeMesh(obj);
                        });
                    }
                    if (this.terrainMesh && g.children && g.children.indexOf(this.terrainMesh) >= 0) {
                        this.terrainMesh = null;
                    }
                } else {
                    keep.push(g);
                }
            }
            this._groups = keep;

            // Portas de teleporte do andar
            this._doorColliders = this._doorColliders.filter(d => d.floor !== lv);

            // Paredes do andar
            this._wallColliders = this._wallColliders.filter(c => c.floor !== lv);
            this._objColliders = this._objColliders.filter(c => c.floor !== lv);

            // Colliders de objetos do 1º andar
            // obj colliders já filtrados acima por floor

            // Baús / anim / embers órfãos
            this.chests = this.chests.filter(ch => {
                if (!ch) return false;
                let p = ch.parent;
                while (p) {
                    if (p.userData && p.userData.floor === lv) return false;
                    p = p.parent;
                }
                // Se o grupo pai sumiu da cena
                if (!ch.parent) return false;
                return true;
            });

            this._anim = this._anim.filter(a => {
                if (a.mesh && a.mesh.parent) return true;
                if (a.light && a.light.parent) return true;
                return false;
            });
            this._embers = this._embers.filter(m => m && m.parent);

            this._loadedFloors[lv] = false;
            if (this._activeFloor === lv) this._activeFloor = null;
        }

        getFloorName(level) {
            const names = {
                1: 'Grande Salão',
                2: 'Tesouraria',
                3: 'Biblioteca',
                4: 'Arsenal',
                5: 'Sala Mágica',
                6: 'Sala do Rei'
            };
            return names[level] || ('Andar ' + level);
        }

        /**
         * Gera textura procedural em canvas (leve, sem assets externos).
         * kind: 'stone' | 'brick' | 'plank' | 'tile' | 'carpet' | 'marble' | 'rune' | 'metal'
         */
        _makeTexture(kind, w, h, opts) {
            opts = opts || {};
            const canvas = document.createElement('canvas');
            canvas.width = w || 256;
            canvas.height = h || 256;
            const ctx = canvas.getContext('2d');
            const rng = (a, b) => a + Math.random() * (b - a);

            if (kind === 'stone') {
                const base = opts.base || '#4b5563';
                ctx.fillStyle = base;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                // Blocos irregulares
                for (let y = 0; y < canvas.height; y += 28) {
                    const off = (Math.floor(y / 28) % 2) * 20;
                    for (let x = -20; x < canvas.width; x += 40) {
                        const shade = rng(-18, 18);
                        ctx.fillStyle = `rgb(${75 + shade},${85 + shade},${99 + shade})`;
                        ctx.fillRect(x + off + 1, y + 1, 38, 26);
                        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
                        ctx.lineWidth = 1.5;
                        ctx.strokeRect(x + off + 1, y + 1, 38, 26);
                    }
                }
                // Ruído / musgo
                for (let i = 0; i < 900; i++) {
                    const gx = rng(0, canvas.width), gy = rng(0, canvas.height);
                    ctx.fillStyle = `rgba(${rng(20, 60)},${rng(30, 70)},${rng(20, 50)},${rng(0.05, 0.2)})`;
                    ctx.fillRect(gx, gy, rng(1, 3), rng(1, 3));
                }
            } else if (kind === 'brick') {
                ctx.fillStyle = opts.base || '#6b3a2a';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                const bw = 36, bh = 16;
                for (let row = 0; row < canvas.height / bh + 1; row++) {
                    const off = (row % 2) * (bw * 0.5);
                    for (let col = -1; col < canvas.width / bw + 1; col++) {
                        const shade = rng(-20, 15);
                        ctx.fillStyle = `rgb(${120 + shade},${55 + shade * 0.5},${40 + shade * 0.4})`;
                        ctx.fillRect(col * bw + off + 1, row * bh + 1, bw - 2, bh - 2);
                    }
                }
            } else if (kind === 'plank') {
                ctx.fillStyle = opts.base || '#5c4033';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                const pw = canvas.width / 6;
                for (let i = 0; i < 6; i++) {
                    const shade = rng(-15, 20);
                    ctx.fillStyle = `rgb(${90 + shade},${60 + shade * 0.6},${40 + shade * 0.4})`;
                    ctx.fillRect(i * pw + 1, 0, pw - 2, canvas.height);
                    // Veios
                    ctx.strokeStyle = 'rgba(30,15,8,0.25)';
                    for (let y = 0; y < canvas.height; y += 8) {
                        ctx.beginPath();
                        ctx.moveTo(i * pw + 4, y);
                        ctx.lineTo(i * pw + pw - 4, y + rng(-3, 3));
                        ctx.stroke();
                    }
                }
            } else if (kind === 'tile') {
                const c1 = opts.c1 || '#374151';
                const c2 = opts.c2 || '#1f2937';
                const ts = 32;
                for (let y = 0; y < canvas.height; y += ts) {
                    for (let x = 0; x < canvas.width; x += ts) {
                        ctx.fillStyle = ((x / ts + y / ts) % 2 === 0) ? c1 : c2;
                        ctx.fillRect(x, y, ts, ts);
                        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
                        ctx.strokeRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
                    }
                }
            } else if (kind === 'carpet') {
                ctx.fillStyle = opts.base || '#7f1d1d';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                // Borda dourada
                ctx.strokeStyle = opts.trim || '#d97706';
                ctx.lineWidth = 10;
                ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);
                ctx.lineWidth = 3;
                ctx.strokeRect(22, 22, canvas.width - 44, canvas.height - 44);
                // Motivo central
                ctx.fillStyle = opts.trim || '#d97706';
                ctx.globalAlpha = 0.35;
                ctx.beginPath();
                ctx.arc(canvas.width / 2, canvas.height / 2, 40, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            } else if (kind === 'marble') {
                ctx.fillStyle = opts.base || '#e7e5e4';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                for (let i = 0; i < 18; i++) {
                    ctx.strokeStyle = `rgba(80,70,90,${rng(0.08, 0.22)})`;
                    ctx.lineWidth = rng(1, 3);
                    ctx.beginPath();
                    ctx.moveTo(rng(0, canvas.width), rng(0, canvas.height));
                    for (let j = 0; j < 5; j++) {
                        ctx.quadraticCurveTo(
                            rng(0, canvas.width), rng(0, canvas.height),
                            rng(0, canvas.width), rng(0, canvas.height)
                        );
                    }
                    ctx.stroke();
                }
            } else if (kind === 'rune') {
                ctx.fillStyle = opts.base || '#1e1b4b';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                // Grade de pedra
                for (let y = 0; y < canvas.height; y += 32) {
                    for (let x = 0; x < canvas.width; x += 32) {
                        ctx.strokeStyle = 'rgba(100,80,160,0.25)';
                        ctx.strokeRect(x + 1, y + 1, 30, 30);
                    }
                }
                // Runas
                ctx.fillStyle = opts.glow || '#22d3ee';
                ctx.font = 'bold 18px serif';
                const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊ';
                for (let i = 0; i < 24; i++) {
                    ctx.globalAlpha = rng(0.3, 0.85);
                    ctx.fillText(runes[i % runes.length], rng(8, canvas.width - 20), rng(20, canvas.height - 8));
                }
                ctx.globalAlpha = 1;
            } else if (kind === 'metal') {
                const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
                g.addColorStop(0, '#71717a');
                g.addColorStop(0.5, '#3f3f46');
                g.addColorStop(1, '#52525b');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                for (let i = 0; i < 40; i++) {
                    ctx.strokeStyle = `rgba(255,255,255,${rng(0.03, 0.12)})`;
                    ctx.beginPath();
                    ctx.moveTo(rng(0, canvas.width), 0);
                    ctx.lineTo(rng(0, canvas.width), canvas.height);
                    ctx.stroke();
                }
            } else if (kind === 'book') {
                // Capa de couro com lombada e detalhes dourados
                const base = opts.base || '#1e3a5f';
                ctx.fillStyle = base;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                // textura de couro (manchas)
                for (let i = 0; i < 500; i++) {
                    const shade = rng(-25, 20);
                    const r = parseInt(base.slice(1, 3), 16) || 30;
                    const g0 = parseInt(base.slice(3, 5), 16) || 58;
                    const b0 = parseInt(base.slice(5, 7), 16) || 95;
                    ctx.fillStyle = `rgba(${Math.max(0, r + shade)},${Math.max(0, g0 + shade)},${Math.max(0, b0 + shade)},0.35)`;
                    ctx.fillRect(rng(0, canvas.width), rng(0, canvas.height), rng(2, 8), rng(2, 8));
                }
                // faixa de lombada
                ctx.fillStyle = 'rgba(0,0,0,0.25)';
                ctx.fillRect(0, 0, canvas.width * 0.18, canvas.height);
                // linhas douradas horizontais
                ctx.strokeStyle = opts.gold || '#d4a017';
                ctx.lineWidth = 3;
                ctx.globalAlpha = 0.75;
                ctx.beginPath();
                ctx.moveTo(canvas.width * 0.22, canvas.height * 0.2);
                ctx.lineTo(canvas.width * 0.92, canvas.height * 0.2);
                ctx.moveTo(canvas.width * 0.22, canvas.height * 0.8);
                ctx.lineTo(canvas.width * 0.92, canvas.height * 0.8);
                ctx.stroke();
                // retângulo decorativo central
                ctx.lineWidth = 2;
                ctx.strokeRect(canvas.width * 0.3, canvas.height * 0.32, canvas.width * 0.45, canvas.height * 0.36);
                // título falso
                ctx.fillStyle = opts.gold || '#d4a017';
                ctx.font = 'bold 14px serif';
                ctx.fillText('✦ ✦ ✦', canvas.width * 0.38, canvas.height * 0.52);
                ctx.globalAlpha = 1;
            } else if (kind === 'pages') {
                // Corte das páginas (creme com linhas)
                ctx.fillStyle = opts.base || '#f5f0e6';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                for (let y = 0; y < canvas.height; y += 3) {
                    ctx.strokeStyle = `rgba(180,160,130,${rng(0.15, 0.4)})`;
                    ctx.beginPath();
                    ctx.moveTo(0, y + rng(0, 1));
                    ctx.lineTo(canvas.width, y + rng(0, 1));
                    ctx.stroke();
                }
            } else {
                ctx.fillStyle = opts.base || '#666';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
            }

            const tex = new THREE.CanvasTexture(canvas);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(opts.repeatX || 1, opts.repeatY || 1);
            tex.anisotropy = 4;
            tex.needsUpdate = true;
            return tex;
        }

        _matFromTex(map, extras) {
            extras = extras || {};
            return new THREE.MeshStandardMaterial(Object.assign({
                map: map,
                roughness: extras.roughness != null ? extras.roughness : 0.88,
                metalness: extras.metalness != null ? extras.metalness : 0.05,
                color: extras.color != null ? extras.color : 0xffffff
            }, extras.more || {}));
        }

        _initSharedAssets() {
            // Texturas base
            const texStone = this._makeTexture('stone', 256, 256, { repeatX: 3, repeatY: 2 });
            const texStoneDark = this._makeTexture('stone', 256, 256, { base: '#1f2937', repeatX: 2, repeatY: 2 });
            const texBrick = this._makeTexture('brick', 256, 256, { repeatX: 2, repeatY: 2 });
            const texPlank = this._makeTexture('plank', 256, 256, { repeatX: 2, repeatY: 1 });
            const texPlankDark = this._makeTexture('plank', 256, 256, { base: '#3d2914', repeatX: 2, repeatY: 1 });
            const texMarble = this._makeTexture('marble', 256, 256, { repeatX: 2, repeatY: 2 });
            const texTileHall = this._makeTexture('tile', 256, 256, { c1: '#4b5563', c2: '#374151', repeatX: 4, repeatY: 4 });
            const texTileGold = this._makeTexture('tile', 256, 256, { c1: '#a16207', c2: '#713f12', repeatX: 4, repeatY: 4 });
            const texTileLib = this._makeTexture('plank', 256, 256, { base: '#4a3728', repeatX: 3, repeatY: 3 });
            const texTileArm = this._makeTexture('metal', 256, 256, { repeatX: 3, repeatY: 3 });
            const texTileMagic = this._makeTexture('rune', 256, 256, { repeatX: 2, repeatY: 2 });
            const texTileBoss = this._makeTexture('marble', 256, 256, { base: '#292524', repeatX: 3, repeatY: 3 });
            const texCarpet = this._makeTexture('carpet', 256, 256, { repeatX: 1, repeatY: 2 });

            this._textures = [
                texStone, texStoneDark, texBrick, texPlank, texPlankDark, texMarble,
                texTileHall, texTileGold, texTileLib, texTileArm, texTileMagic, texTileBoss, texCarpet
            ];

            this._mats = {
                stone: this._matFromTex(texStone, { roughness: 0.92, metalness: 0.04 }),
                stoneLight: this._matFromTex(texStone, { roughness: 0.9, metalness: 0.03, color: 0xc4c9d0 }),
                stoneDark: this._matFromTex(texStoneDark, { roughness: 0.93, metalness: 0.05 }),
                stoneWorn: this._matFromTex(texBrick, { roughness: 0.94, metalness: 0.03 }),
                // Piso padrão (fallback)
                floor: this._matFromTex(texTileHall, { roughness: 0.85, metalness: 0.06 }),
                // Pisos temáticos por andar
                floor1: this._matFromTex(texTileHall, { roughness: 0.85, metalness: 0.06 }),
                floor2: this._matFromTex(texTileGold, { roughness: 0.7, metalness: 0.25 }),
                floor3: this._matFromTex(texTileLib, { roughness: 0.88, metalness: 0.02 }),
                floor4: this._matFromTex(texTileArm, { roughness: 0.55, metalness: 0.55 }),
                floor5: this._matFromTex(texTileMagic, {
                    roughness: 0.6, metalness: 0.15,
                    more: { emissive: 0x1e1b4b, emissiveIntensity: 0.15 }
                }),
                floor6: this._matFromTex(texTileBoss, {
                    roughness: 0.75, metalness: 0.12,
                    more: { emissive: 0x450a0a, emissiveIntensity: 0.08 }
                }),
                // Paredes levemente tintadas por andar (clone de stone)
                wall1: this._matFromTex(texStone, { roughness: 0.92, color: 0xb0b8c4 }),
                wall2: this._matFromTex(texStone, { roughness: 0.9, color: 0xc4a574 }),
                wall3: this._matFromTex(texStone, { roughness: 0.92, color: 0x8b7355 }),
                wall4: this._matFromTex(texStoneDark, { roughness: 0.88, color: 0x6b7280 }),
                wall5: this._matFromTex(texStoneDark, {
                    roughness: 0.85, color: 0x6366f1,
                    more: { emissive: 0x312e81, emissiveIntensity: 0.12 }
                }),
                wall6: this._matFromTex(texStoneDark, {
                    roughness: 0.9, color: 0x7f1d1d,
                    more: { emissive: 0x450a0a, emissiveIntensity: 0.1 }
                }),
                wood: this._matFromTex(texPlank, { roughness: 0.88, metalness: 0.02 }),
                woodDark: this._matFromTex(texPlankDark, { roughness: 0.9, metalness: 0.02 }),
                iron: this._matFromTex(texTileArm, { roughness: 0.45, metalness: 0.75 }),
                bronze: new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.4, metalness: 0.6 }),
                gold: new THREE.MeshStandardMaterial({
                    color: 0xfbbf24, roughness: 0.3, metalness: 0.85,
                    emissive: 0xb45309, emissiveIntensity: 0.18
                }),
                carpet: this._matFromTex(texCarpet, { roughness: 0.95, metalness: 0 }),
                banner: new THREE.MeshStandardMaterial({
                    color: 0x7f1d1d, roughness: 0.85, metalness: 0,
                    emissive: 0x450a0a, emissiveIntensity: 0.1, side: THREE.DoubleSide
                }),
                torchGlow: new THREE.MeshStandardMaterial({
                    color: 0xff6b00, emissive: 0xff4500, emissiveIntensity: 1.0
                }),
                crystal: new THREE.MeshStandardMaterial({
                    color: 0xa78bfa, emissive: 0x7c3aed, emissiveIntensity: 0.8,
                    transparent: true, opacity: 0.9, metalness: 0.3, roughness: 0.2
                }),
                bone: new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.7, metalness: 0.05 }),
                book: new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.85, metalness: 0 }),
                // Capas de livros com textura procedural
                bookBlue: this._matFromTex(this._makeTexture('book', 128, 256, { base: '#1e3a5f', gold: '#d4a017', repeatX: 1, repeatY: 1 }), { roughness: 0.82, metalness: 0.05 }),
                bookRed: this._matFromTex(this._makeTexture('book', 128, 256, { base: '#7f1d1d', gold: '#fbbf24', repeatX: 1, repeatY: 1 }), { roughness: 0.82, metalness: 0.05 }),
                bookGreen: this._matFromTex(this._makeTexture('book', 128, 256, { base: '#14532d', gold: '#a3e635', repeatX: 1, repeatY: 1 }), { roughness: 0.82, metalness: 0.05 }),
                bookBrown: this._matFromTex(this._makeTexture('book', 128, 256, { base: '#5c3d1e', gold: '#d4a017', repeatX: 1, repeatY: 1 }), { roughness: 0.85, metalness: 0.04 }),
                bookPurple: this._matFromTex(this._makeTexture('book', 128, 256, { base: '#4c1d95', gold: '#e9d5ff', repeatX: 1, repeatY: 1 }), { roughness: 0.8, metalness: 0.06 }),
                bookBlack: this._matFromTex(this._makeTexture('book', 128, 256, { base: '#1c1917', gold: '#a8a29e', repeatX: 1, repeatY: 1 }), { roughness: 0.78, metalness: 0.08 }),
                bookPages: this._matFromTex(this._makeTexture('pages', 64, 128, { repeatX: 1, repeatY: 2 }), { roughness: 0.95, metalness: 0 }),
                magic: new THREE.MeshStandardMaterial({
                    color: 0x22d3ee, emissive: 0x0891b2, emissiveIntensity: 0.6,
                    transparent: true, opacity: 0.75, roughness: 0.25, metalness: 0.2
                }),
                portalUp: new THREE.MeshStandardMaterial({
                    color: 0x22d3ee, emissive: 0x0891b2, emissiveIntensity: 0.7,
                    transparent: true, opacity: 0.55, side: THREE.DoubleSide
                }),
                portalDown: new THREE.MeshStandardMaterial({
                    color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.65,
                    transparent: true, opacity: 0.55, side: THREE.DoubleSide
                })
            };
            this._geos = {
                box: new THREE.BoxGeometry(1, 1, 1),
                sphere: new THREE.SphereGeometry(0.5, 6, 5),
                cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
                cone: new THREE.ConeGeometry(0.5, 1, 6),
                plane: new THREE.PlaneGeometry(1, 1)
            };
        }

        _addGroup(name, floor) {
            const g = new THREE.Group();
            g.name = name;
            g.userData = g.userData || {};
            if (floor != null) g.userData.floor = floor;
            this.scene.add(g);
            this._groups.push(g);
            return g;
        }

        _mesh(geo, mat, x, y, z, sx, sy, sz) {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x, y, z);
            if (sx != null) m.scale.set(sx, sy != null ? sy : sx, sz != null ? sz : sx);
            m.castShadow = false;
            m.receiveShadow = true;
            return m;
        }

        /**
         * Tocha de parede. wallDir: normal da parede apontando para o interior
         * (ex: parede oeste wallX=-hw → wallDir=+1 em X).
         */
        createTorch(x, y, z, parent, withLight, wallDirX, wallDirZ) {
            const M = this._mats;
            const g = new THREE.Group();
            g.position.set(x, y, z);

            // Orientação: empurra a tocha para a parede
            const dx = wallDirX || 0;
            const dz = wallDirZ || 0;

            // Suporte de ferro fixado na parede
            const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.22), M.iron);
            bracket.position.set(-dx * 0.05, 0, -dz * 0.05);
            g.add(bracket);

            // Braço
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.35), M.iron);
            arm.position.set(dx * 0.18, 0.02, dz * 0.18);
            g.add(arm);

            // Cesto / cup
            const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.14, 8), M.iron);
            cup.position.set(dx * 0.32, 0.08, dz * 0.32);
            g.add(cup);

            // Chama
            const flame = new THREE.Mesh(
                new THREE.SphereGeometry(0.14, 8, 8),
                M.torchGlow
            );
            flame.position.set(dx * 0.32, 0.28, dz * 0.32);
            flame.scale.set(1, 1.25, 1);
            g.add(flame);
            this._embers.push(flame);

            let light = null;
            if (withLight) {
                light = new THREE.PointLight(0xff6a00, 0.75, 11, 2);
                light.position.set(dx * 0.32, 0.35, dz * 0.32);
                g.add(light);
            }
            parent.add(g);
            this._anim.push({ type: 'torch', mesh: flame, light: light, phase: Math.random() * 6 });
            return flame;
        }


        _makeChest(scale, x, y, z, parent) {
            const s = scale || 1;
            const g = new THREE.Group();
            g.name = 'treasure_chest';

            const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a1f, roughness: 0.88, metalness: 0.04 });
            const woodDark = new THREE.MeshStandardMaterial({ color: 0x4e2e12, roughness: 0.9, metalness: 0.04 });
            const woodDeep = new THREE.MeshStandardMaterial({ color: 0x2c1808, roughness: 0.92 });
            const gold = new THREE.MeshStandardMaterial({
                color: 0xc9a03a, roughness: 0.38, metalness: 0.78,
                emissive: 0x5a4010, emissiveIntensity: 0.15
            });
            const goldDark = new THREE.MeshStandardMaterial({ color: 0x8a6a1c, roughness: 0.45, metalness: 0.7 });

            const body = new THREE.Mesh(new THREE.BoxGeometry(1.7 * s, 0.9 * s, 1.1 * s), wood);
            body.position.y = 0.52 * s;
            body.castShadow = true;
            body.receiveShadow = true;
            g.add(body);

            for (const yy of [0.22, 0.78]) {
                const band = new THREE.Mesh(new THREE.BoxGeometry(1.78 * s, 0.1 * s, 1.18 * s), gold);
                band.position.y = yy * s;
                g.add(band);
            }
            for (const sx of [-0.72, 0.72]) {
                const strap = new THREE.Mesh(new THREE.BoxGeometry(0.12 * s, 0.9 * s, 1.16 * s), goldDark);
                strap.position.set(sx * s, 0.52 * s, 0);
                g.add(strap);
            }

            const lock = new THREE.Mesh(new THREE.BoxGeometry(0.26 * s, 0.3 * s, 0.1 * s), gold);
            lock.position.set(0, 0.72 * s, 0.58 * s);
            g.add(lock);

            ChestInterior.add(g, { w: 1.7 * s, d: 1.1 * s, topY: 0.97 * s, s: s });
            const lidPivot = new THREE.Group();
            lidPivot.position.set(0, 0.97 * s, -0.55 * s);
            g.add(lidPivot);

            const lid = new THREE.Mesh(new THREE.BoxGeometry(1.72 * s, 0.2 * s, 1.12 * s), wood);
            lid.position.set(0, 0.04 * s, 0.55 * s);
            lid.castShadow = true;
            lidPivot.add(lid);

            const lidTop = new THREE.Mesh(new THREE.BoxGeometry(1.68 * s, 0.12 * s, 1.05 * s), woodDark);
            lidTop.position.set(0, 0.16 * s, 0.55 * s);
            lidPivot.add(lidTop);

            const lidBand = new THREE.Mesh(new THREE.BoxGeometry(1.76 * s, 0.08 * s, 1.16 * s), gold);
            lidBand.position.set(0, 0.08 * s, 0.55 * s);
            lidPivot.add(lidBand);

            g.position.set(x, y, z);
            g.userData = { opened: false, baseY: y, lidPivot: lidPivot, type: 'chest' };
            parent.add(g);
            this.chests.push(g);
            const floorLv = parent && parent.userData && parent.userData.floor != null
                ? parent.userData.floor
                : this._playerFloor;
            this._objColliders.push({
                x: x, z: z, radius: 1.15 * s, type: 'chest', floor: floorLv
            });
            return g;
        }


        /**
         * Casca do andar: piso, teto, 4 paredes.
         * - Leste (x = +hallW): porta SUBIR (se level < 6)
         * - Oeste (x = -hallW): porta DESCER (se level > 1)
         * - Sul (z = +hallD): porta de saída só no 1º
         * Nenhuma escada.
         */
        _buildFloorShell(level, fy) {
            const group = this._addGroup('floor_' + level, level);
            const M = this._mats;
            const hw = this.cfg.hallW;
            const hd = this.cfg.hallD;
            const T = 1.3;
            const H = FLOOR_H - 0.4;

            // Helper: collider de parede (todos os andares — câmera + jogador)
            const addWall = (x, z, halfW, halfD) => {
                this._wallColliders.push({
                    x, z, halfW, halfD, type: 'wall', floor: level
                });
            };

            // Materiais temáticos do andar
            const floorMat = M['floor' + level] || M.floor;
            const wallMat = M['wall' + level] || M.stone;

            // Piso
            const floor = this._mesh(
                new THREE.BoxGeometry(hw * 2 + 2, 0.35, hd * 2 + 2),
                floorMat, 0, fy - 0.05, 0
            );
            group.add(floor);
            if (level === 1) this.terrainMesh = floor;

            // Teto
            group.add(this._mesh(
                new THREE.BoxGeometry(hw * 2 + 2, 0.3, hd * 2 + 2),
                M.stoneDark, 0, fy + H, 0
            ));

            // Norte (z = -hd) — parede sólida
            group.add(this._mesh(
                new THREE.BoxGeometry(hw * 2 + T * 2, H, T),
                wallMat, 0, fy + H * 0.5, -hd
            ));
            addWall(0, -hd, hw + T, T * 0.7);

            // Sul (z = +hd) — no 1º: porta de saída para mapa3; demais: sólido
            if (level === 1) {
                this._exitDoorWall(group, fy, H, M, hd, T, hw);
            } else {
                group.add(this._mesh(
                    new THREE.BoxGeometry(hw * 2 + T * 2, H, T),
                    wallMat, 0, fy + H * 0.5, hd
                ));
                addWall(0, hd, hw + T, T * 0.7);
            }

            // Oeste (x = -hw) — porta DESCER se level > 1
            if (level > 1) {
                this._buildTeleportDoor(group, level, fy, H, M, 'down', -hw, 0);
            } else {
                group.add(this._mesh(
                    new THREE.BoxGeometry(T, H, hd * 2),
                    wallMat, -hw, fy + H * 0.5, 0
                ));
                addWall(-hw, 0, T * 0.7, hd);
            }

            // Leste (x = +hw) — porta SUBIR se level < 6
            if (level < 6) {
                this._buildTeleportDoor(group, level, fy, H, M, 'up', hw, 0);
            } else {
                group.add(this._mesh(
                    new THREE.BoxGeometry(T, H, hd * 2),
                    wallMat, hw, fy + H * 0.5, 0
                ));
                addWall(hw, 0, T * 0.7, hd);
            }

            // Tochas decorativas (mais altas com o novo pé-direito)
            this.createTorch(-hw + 1.0, fy + 4.2, -hd + 3, group, level === 1 || level === 6);
            this.createTorch(hw - 1.5, fy + 4.2, hd - 3, group, false);
        }

        /**
         * Porta de teleporte (subir ou descer). Zero escadas.
         * direction: 'up' | 'down'
         * wallX: X da parede onde a porta fica
         */
        _buildTeleportDoor(group, level, fy, H, M, direction, wallX, doorZ) {
            const isUp = direction === 'up';
            const targetFloor = isUp ? level + 1 : level - 1;
            const doorGap = 3.6;
            const frameH = 4.4;          // altura do vão da porta
            const wallThickness = 1.3;
            const halfD = this.cfg.hallD;
            const wallMat = M['wall' + level] || M.stone;
            const openDir = wallX > 0 ? -1 : 1; // aponta para o interior

            // === PAREDE INTEIRA em Z (norte + sul), altura total H ===
            // Assim não existe “buraco” vertical ao lado da porta.
            const northLen = Math.max(0, doorZ - doorGap * 0.5 - (-halfD));
            const southLen = Math.max(0, halfD - (doorZ + doorGap * 0.5));

            if (northLen > 0.5) {
                const nz = (-halfD + (doorZ - doorGap * 0.5)) * 0.5;
                group.add(this._mesh(
                    new THREE.BoxGeometry(wallThickness, H, northLen),
                    wallMat, wallX, fy + H * 0.5, nz
                ));
                this._wallColliders.push({
                    x: wallX, z: nz,
                    halfW: wallThickness * 0.7, halfD: northLen * 0.5,
                    type: 'wall', floor: level
                });
            }
            if (southLen > 0.5) {
                const sz = ((doorZ + doorGap * 0.5) + halfD) * 0.5;
                group.add(this._mesh(
                    new THREE.BoxGeometry(wallThickness, H, southLen),
                    wallMat, wallX, fy + H * 0.5, sz
                ));
                this._wallColliders.push({
                    x: wallX, z: sz,
                    halfW: wallThickness * 0.7, halfD: southLen * 0.5,
                    type: 'wall', floor: level
                });
            }

            // === FAIXA DE PEDRA ACIMA DA PORTA (do topo do vão até o teto) ===
            // Fecha 100% a fresta superior no vão da porta.
            const topBandH = H - frameH;
            if (topBandH > 0.05) {
                group.add(this._mesh(
                    new THREE.BoxGeometry(wallThickness, topBandH, doorGap + 0.05),
                    wallMat,
                    wallX,
                    fy + frameH + topBandH * 0.5,
                    doorZ
                ));
            }

            // === MOLDURA (lintol + pilastras) ===
            // Lintol logo acima das folhas
            group.add(this._mesh(
                new THREE.BoxGeometry(wallThickness + 0.25, 0.35, doorGap + 0.5),
                M.stoneLight,
                wallX,
                fy + frameH - 0.05,
                doorZ
            ));
            // Pilastras laterais (altura do vão)
            for (const side of [-1, 1]) {
                group.add(this._mesh(
                    new THREE.BoxGeometry(wallThickness + 0.15, frameH, 0.38),
                    wallMat,
                    wallX,
                    fy + frameH * 0.5,
                    doorZ + side * (doorGap * 0.5 + 0.12)
                ));
            }

            // === FOLHAS DE MADEIRA — do chão até o lintol (sem fresta) ===
            const leafH = frameH - 0.28; // sobe até encostar no lintol
            const leafW = doorGap * 0.495;
            for (const side of [-1, 1]) {
                group.add(this._mesh(
                    new THREE.BoxGeometry(0.22, leafH, leafW),
                    M.woodDark,
                    wallX + openDir * 0.08,
                    fy + leafH * 0.5,
                    doorZ + side * (leafW * 0.5 + 0.005)
                ));
            }

            // Faixas de ferro
            group.add(this._mesh(
                new THREE.BoxGeometry(0.28, 0.12, doorGap * 0.95),
                M.iron, wallX + openDir * 0.1, fy + leafH * 0.4, doorZ
            ));
            group.add(this._mesh(
                new THREE.BoxGeometry(0.28, 0.1, doorGap * 0.95),
                M.iron, wallX + openDir * 0.1, fy + leafH * 0.7, doorZ
            ));
            // Maçaneta
            group.add(this._mesh(
                this._geos.sphere,
                M.bronze || M.iron,
                wallX + openDir * 0.26,
                fy + leafH * 0.4,
                doorZ + 0.12,
                0.12, 0.12, 0.12
            ));

            // Luz sutil na porta (sem plano/retângulo na frente)
            const pLight = new THREE.PointLight(isUp ? 0x22d3ee : 0xf97316, 0.22, 5.5, 2);
            pLight.position.set(wallX + openDir * 0.55, fy + 2.0, doorZ);
            group.add(pLight);

            // Destino: centro do andar alvo
            this._doorColliders.push({
                x: wallX + openDir * 1.2,
                z: doorZ,
                radius: 1.8,
                type: 'teleport',
                floor: level,
                direction: direction,
                targetFloor: targetFloor,
                targetX: 0,
                targetY: F[targetFloor] + 0.1,
                targetZ: 0,
                label: isUp
                    ? ('Subir para o ' + targetFloor + 'º andar')
                    : ('Descer para o ' + targetFloor + 'º andar')
            });
        }

        /**
         * Parede sul do 1º com porta FECHADA e SÓLIDA.
         * O jogador NÃO atravessa — precisa chegar perto e apertar E para sair.
         */
        _exitDoorWall(group, fy, H, M, hd, T, hw) {
            const gap = 4.2;
            const wallW = hw * 2 + T * 2;
            const sideW = (wallW - gap) * 0.5;

            // Painéis de pedra à esquerda e direita do vão
            for (const side of [-1, 1]) {
                const sx = side * (gap * 0.5 + sideW * 0.5);
                group.add(this._mesh(
                    new THREE.BoxGeometry(sideW, H, T),
                    M.stone, sx, fy + H * 0.5, hd
                ));
                this._wallColliders.push({
                    x: sx, z: hd,
                    halfW: sideW * 0.52, halfD: T * 0.7,
                    type: 'wall', floor: 1
                });
            }

            // COLLIDER SÓLIDO no vão da porta (impede atravessar e quebrar o mapa)
            this._wallColliders.push({
                x: 0,
                z: hd - 0.15,
                halfW: gap * 0.52,
                halfD: Math.max(T * 0.85, 0.55),
                type: 'wall',
                floor: 1
            });

            // Altura do vão da porta
            const doorH = 4.4;

            // Pedra CONTÍNUA do topo do vão até o teto (sem fresta)
            const topBandH = H - doorH;
            if (topBandH > 0.05) {
                group.add(this._mesh(
                    new THREE.BoxGeometry(gap + 0.1, topBandH, T),
                    M.stone, 0, fy + doorH + topBandH * 0.5, hd
                ));
            }

            // Lintol (faixa clara logo acima das folhas)
            group.add(this._mesh(
                new THREE.BoxGeometry(gap + 0.55, 0.35, T + 0.16),
                M.stoneLight, 0, fy + doorH - 0.05, hd - 0.05
            ));
            // Pilastras laterais do vão
            for (const side of [-1, 1]) {
                group.add(this._mesh(
                    new THREE.BoxGeometry(0.32, doorH, T + 0.12),
                    M.stone, side * (gap * 0.5 - 0.02), fy + doorH * 0.5, hd - 0.05
                ));
            }

            // Folhas de madeira — do chão até o lintol
            const leafH = doorH - 0.28;
            for (const side of [-1, 1]) {
                group.add(this._mesh(
                    new THREE.BoxGeometry(gap * 0.495, leafH, 0.24),
                    M.woodDark,
                    side * (gap * 0.2475),
                    fy + leafH * 0.5,
                    hd - 0.22
                ));
            }
            // Faixas de ferro + maçaneta
            group.add(this._mesh(
                new THREE.BoxGeometry(gap * 0.92, 0.12, 0.26),
                M.iron, 0, fy + leafH * 0.4, hd - 0.30
            ));
            group.add(this._mesh(
                new THREE.BoxGeometry(gap * 0.92, 0.1, 0.26),
                M.iron, 0, fy + leafH * 0.7, hd - 0.30
            ));
            group.add(this._mesh(
                this._geos.sphere, M.bronze || M.iron,
                0.22, fy + leafH * 0.4, hd - 0.42,
                0.14, 0.14, 0.14
            ));
        }

        // ========== CONTEÚDO DOS ANDARES ==========

        _buildHallAndThrone() {
            const group = this._addGroup('hall_throne', 1);
            const M = this._mats;
            const fy = F[1];
            const hd = this.cfg.hallD;
            const H = FLOOR_H - 0.4;
            const hw = this.cfg.hallW;

            // Tapete central
            group.add(this._mesh(
                new THREE.BoxGeometry(4.5, 0.06, hd * 1.4),
                M.carpet, 0, fy + 0.1, -1
            ));

            // Pilares do chão até o teto
            const colH = H - 0.2;
            for (const pos of [[-6, -6], [6, -6], [-6, 4], [6, 4]]) {
                // Base
                group.add(this._mesh(
                    new THREE.CylinderGeometry(0.7, 0.75, 0.35, 8),
                    M.stone, pos[0], fy + 0.2, pos[1]
                ));
                // Fuste
                group.add(this._mesh(
                    new THREE.CylinderGeometry(0.48, 0.55, colH - 0.7, 8),
                    M.stoneDark, pos[0], fy + colH * 0.5, pos[1]
                ));
                // Capitel
                group.add(this._mesh(
                    new THREE.CylinderGeometry(0.72, 0.5, 0.35, 8),
                    M.stone, pos[0], fy + colH - 0.2, pos[1]
                ));
                this._objColliders.push({ x: pos[0], z: pos[1], radius: 0.9, type: 'column', floor: 1 });
            }

            // Plataforma do trono
            const baseZ = -hd + 4;
            group.add(this._mesh(new THREE.BoxGeometry(8, 0.55, 4.2), M.stone, 0, fy + 0.35, baseZ));
            this._objColliders.push({ x: 0, z: baseZ, halfW: 4.2, halfD: 2.2, type: 'dais', floor: 1 });

            // Trono
            group.add(this._mesh(new THREE.BoxGeometry(2.3, 0.35, 1.6), M.wood, 0, fy + 1.05, baseZ - 0.4));
            group.add(this._mesh(new THREE.BoxGeometry(2.4, 3.0, 0.4), M.woodDark, 0, fy + 2.55, baseZ - 1.15));
            // Braços
            for (const sx of [-1.05, 1.05]) {
                group.add(this._mesh(new THREE.BoxGeometry(0.28, 0.9, 1.4), M.woodDark, sx, fy + 1.55, baseZ - 0.5));
            }
            // Topo decorativo
            group.add(this._mesh(new THREE.BoxGeometry(2.6, 0.25, 0.5), M.gold, 0, fy + 4.15, baseZ - 1.15));
            this._objColliders.push({ x: 0, z: baseZ - 0.5, radius: 1.8, type: 'throne', floor: 1 });

            // Estandartes no fundo
            for (const sx of [-3.2, 3.2]) {
                group.add(this._mesh(new THREE.CylinderGeometry(0.07, 0.08, 5.2, 6), M.iron, sx, fy + 3.0, baseZ - 1.9));
                const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.4), M.banner);
                flag.position.set(sx + Math.sign(sx) * 0.75, fy + 3.4, baseZ - 1.9);
                flag.rotation.y = Math.sign(sx) * 0.15;
                group.add(flag);
            }

            // Tochas nas paredes laterais da plataforma
            this.createTorch(-hw + 0.15, fy + 3.6, baseZ + 1, group, true, 1, 0);
            this.createTorch(hw - 0.15, fy + 3.6, baseZ + 1, group, false, -1, 0);
            this._makeChest(0.95, -7, fy, 8, group);
        }

        _buildTreasury(fy) {
            const group = this._addGroup('treasury', 2);
            const M = this._mats;
            group.add(this._mesh(new THREE.BoxGeometry(5, 0.08, 8), M.carpet, 0, fy + 0.12, 0));
            for (let i = 0; i < 6; i++) {
                const gx = (i % 3 - 1) * 4;
                const gz = (Math.floor(i / 3) - 0.5) * 5;
                group.add(this._mesh(this._geos.sphere, M.gold, gx, fy + 0.45, gz, 0.9, 0.45, 0.9));
            }
            this._makeChest(1.1, -6, fy, -8, group);
            this._makeChest(1.0, 6, fy, -8, group);
            this._makeChest(1.2, 0, fy, 9, group);
            group.add(this._mesh(this._geos.cyl, M.stoneDark, 0, fy + 0.9, -5, 0.9, 1.5, 0.9));
            const gem = this._mesh(this._geos.sphere, M.crystal, 0, fy + 1.9, -5, 0.45, 0.45, 0.45);
            group.add(gem);
            this._anim.push({ type: 'orb', mesh: gem, phase: 0, baseY: fy + 1.9 });
            const light = new THREE.PointLight(0xfbbf24, 0.45, 11, 2);
            light.position.set(0, fy + 3, 0);
            group.add(light);
            // Sólidos
            for (let i = 0; i < 6; i++) {
                const gx = (i % 3 - 1) * 4;
                const gz = (Math.floor(i / 3) - 0.5) * 5;
                this._objColliders.push({ x: gx, z: gz, radius: 1.0, type: 'gold', floor: 2 });
            }
            this._objColliders.push({ x: 0, z: -5, radius: 1.1, type: 'pedestal', floor: 2 });
        }

        _buildLibrary(fy) {
            const group = this._addGroup('library', 3);
            const M = this._mats;
            const hw = this.cfg.hallW;
            const hd = this.cfg.hallD;

            // Estantes detalhadas com prateleiras (vão grande nas laterais para portas)
            const sideD = 4.0;
            const sideZ = 4.0 + sideD * 0.5 + 0.5;
            const shelfDefs = [
                { x: 0, z: -hd + 1.2, w: 12, d: 0.55, h: 3.4, facing: 's' },
                { x: 0, z:  hd - 1.2, w: 9,  d: 0.55, h: 3.4, facing: 'n' },
                { x: -hw + 1.15, z: -sideZ, w: 0.55, d: sideD, h: 3.2, facing: 'e' },
                { x: -hw + 1.15, z:  sideZ, w: 0.55, d: sideD, h: 3.2, facing: 'e' },
                { x:  hw - 1.15, z: -sideZ, w: 0.55, d: sideD, h: 3.2, facing: 'w' },
                { x:  hw - 1.15, z:  sideZ, w: 0.55, d: sideD, h: 3.2, facing: 'w' }
            ];

            for (let si = 0; si < shelfDefs.length; si++) {
                const s = shelfDefs[si];
                const sg = new THREE.Group();
                sg.position.set(s.x, fy, s.z);

                // Estante ao longo de X (norte/sul) ou ao longo de Z (oeste/leste)
                const alongX = (s.facing === 'n' || s.facing === 's');
                const len = alongX ? s.w : s.d;   // comprimento da estante
                const depth = alongX ? s.d : s.w; // profundidade (para a frente)

                // Laterais (duas pontas da estante)
                const sideTh = 0.08;
                for (const t of [-0.5, 0.5]) {
                    const side = new THREE.Mesh(
                        new THREE.BoxGeometry(
                            alongX ? sideTh : depth,
                            s.h,
                            alongX ? depth : sideTh
                        ),
                        M.woodDark
                    );
                    side.position.y = s.h * 0.5;
                    if (alongX) side.position.x = t * (len - sideTh);
                    else side.position.z = t * (len - sideTh);
                    sg.add(side);
                }

                // Fundo fino (sem bloco grosso no meio)
                const back = new THREE.Mesh(
                    new THREE.BoxGeometry(
                        alongX ? len : 0.06,
                        s.h,
                        alongX ? 0.06 : len
                    ),
                    M.woodDark
                );
                back.position.y = s.h * 0.5;
                // cola o fundo na parte de trás
                if (s.facing === 's') back.position.z = -depth * 0.45;
                if (s.facing === 'n') back.position.z =  depth * 0.45;
                if (s.facing === 'e') back.position.x = -depth * 0.45;
                if (s.facing === 'w') back.position.x =  depth * 0.45;
                sg.add(back);

                // Prateleiras + livros detalhados (capa texturizada + páginas)
                const levels = 4;
                const covers = [M.bookBlue, M.bookRed, M.bookGreen, M.bookBrown, M.bookPurple, M.bookBlack];
                for (let lv = 0; lv < levels; lv++) {
                    const yy = 0.28 + lv * ((s.h - 0.35) / levels);

                    // prateleira
                    const plank = new THREE.Mesh(
                        new THREE.BoxGeometry(
                            alongX ? len * 0.96 : depth * 0.9,
                            0.07,
                            alongX ? depth * 0.9 : len * 0.96
                        ),
                        M.wood
                    );
                    plank.position.y = yy;
                    if (s.facing === 's') plank.position.z = 0.02;
                    if (s.facing === 'n') plank.position.z = -0.02;
                    if (s.facing === 'e') plank.position.x = 0.02;
                    if (s.facing === 'w') plank.position.x = -0.02;
                    sg.add(plank);

                    // livros ordenados com modelo em 3 partes (capa + lombada visual + páginas)
                    const nBooks = alongX ? 10 : 7;
                    const gap = 0.015;
                    const totalSpan = len * 0.88;
                    const bw = (totalSpan - gap * (nBooks - 1)) / nBooks;
                    for (let b = 0; b < nBooks; b++) {
                        const bh = 0.34 + (b % 5) * 0.04;
                        const bd = depth * 0.58;
                        const coverMat = covers[(si * 3 + lv + b) % covers.length];
                        const bookG = new THREE.Group();

                        // bloco das páginas (creme)
                        const pages = new THREE.Mesh(
                            new THREE.BoxGeometry(
                                alongX ? bw * 0.88 : bd * 0.92,
                                bh * 0.92,
                                alongX ? bd * 0.92 : bw * 0.88
                            ),
                            M.bookPages
                        );
                        bookG.add(pages);

                        // capa (ligeiramente maior)
                        const cover = new THREE.Mesh(
                            new THREE.BoxGeometry(
                                alongX ? bw : bd,
                                bh,
                                alongX ? bd : bw
                            ),
                            coverMat
                        );
                        // capa um pouco atrás das páginas para mostrar o corte
                        if (alongX) cover.position.z = s.facing === 's' ? -0.01 : 0.01;
                        else cover.position.x = s.facing === 'e' ? -0.01 : 0.01;
                        bookG.add(cover);

                        // lombada (faixa na lateral do livro)
                        const spine = new THREE.Mesh(
                            new THREE.BoxGeometry(
                                alongX ? bw * 0.12 : bd * 0.08,
                                bh * 1.02,
                                alongX ? bd * 0.08 : bw * 0.12
                            ),
                            coverMat
                        );
                        if (alongX) spine.position.x = -bw * 0.42;
                        else spine.position.z = -bw * 0.42;
                        bookG.add(spine);

                        const offset = -totalSpan * 0.5 + bw * 0.5 + b * (bw + gap);
                        const front = depth * 0.1;
                        if (alongX) {
                            bookG.position.set(
                                offset,
                                yy + bh * 0.5 + 0.04,
                                s.facing === 's' ? front : -front
                            );
                        } else {
                            bookG.position.set(
                                s.facing === 'e' ? front : -front,
                                yy + bh * 0.5 + 0.04,
                                offset
                            );
                        }
                        sg.add(bookG);
                    }
                }

                // Topo
                const top = new THREE.Mesh(
                    new THREE.BoxGeometry(
                        alongX ? len * 1.02 : depth * 1.05,
                        0.1,
                        alongX ? depth * 1.05 : len * 1.02
                    ),
                    M.wood
                );
                top.position.y = s.h + 0.08;
                sg.add(top);

                group.add(sg);
            }

            // Mesa com pernas
            const table = new THREE.Group();
            table.position.set(0, fy, 2);
            const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 1.5), M.wood);
            top.position.y = 1.05;
            table.add(top);
            // pernas
            for (const px of [-1.45, 1.45]) {
                for (const pz of [-0.55, 0.55]) {
                    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 0.14), M.woodDark);
                    leg.position.set(px, 0.5, pz);
                    table.add(leg);
                }
            }
            // alguns livros/pergaminhos em cima
            table.add(this._mesh(this._geos.box, M.book, -0.6, 1.2, 0.1, 0.35, 0.08, 0.45));
            table.add(this._mesh(this._geos.box, M.bronze, 0.5, 1.22, -0.15, 0.4, 0.1, 0.3));
            group.add(table);

            this._makeChest(0.9, 5, fy, 8, group);
            const light = new THREE.PointLight(0xffcc88, 0.45, 12, 2);
            light.position.set(0, fy + 4.2, 0);
            group.add(light);
            // Sólidos: mesa + estantes
            this._objColliders.push({ x: 0, z: 2, halfW: 1.9, halfD: 0.9, type: 'table', floor: 3 });
            // Norte / Sul
            this._objColliders.push({ x: 0, z: -hd + 1.2, halfW: 6.2, halfD: 0.45, type: 'shelf', floor: 3 });
            this._objColliders.push({ x: 0, z:  hd - 1.2, halfW: 4.8, halfD: 0.45, type: 'shelf', floor: 3 });
            // Oeste / Leste (dois blocos cada) — mesmos offsets das estantes
            for (const z of [-sideZ, sideZ]) {
                this._objColliders.push({ x: -hw + 1.15, z: z, halfW: 0.45, halfD: sideD * 0.55, type: 'shelf', floor: 3 });
                this._objColliders.push({ x:  hw - 1.15, z: z, halfW: 0.45, halfD: sideD * 0.55, type: 'shelf', floor: 3 });
            }
        }

        _buildArmory(fy) {
            const group = this._addGroup('armory', 4);
            const M = this._mats;
            const hw = this.cfg.hallW;
            const hd = this.cfg.hallD;

            // --- Lança decorativa (estilo player) ---
            const makeSpear = (x, y, z) => {
                const g = new THREE.Group();
                const above = 1.35, below = 0.4;
                const shaftLen = above + below;
                const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, shaftLen, 8), M.wood);
                shaft.position.y = (above - below) * 0.5;
                g.add(shaft);
                const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.35, 6), M.iron);
                tip.position.y = above + 0.14;
                g.add(tip);
                const cross = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.04), M.iron);
                cross.position.y = above - 0.06;
                g.add(cross);
                const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.2, 8), M.iron);
                grip.position.y = 0;
                g.add(grip);
                g.position.set(x, y, z);
                return g;
            };

            // --- Espada decorativa ---
            const makeSword = (x, y, z) => {
                const g = new THREE.Group();
                const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 0.05), M.iron);
                blade.position.y = 0.4;
                g.add(blade);
                const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 4), M.iron);
                tip.position.y = 1.0;
                tip.rotation.y = Math.PI / 4;
                g.add(tip);
                const guard = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.06, 0.1), M.bronze || M.iron);
                guard.position.y = -0.08;
                g.add(guard);
                const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.32, 8), M.woodDark);
                hilt.position.y = -0.28;
                g.add(hilt);
                const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), M.bronze || M.iron);
                pommel.position.y = -0.48;
                g.add(pommel);
                g.position.set(x, y, z);
                return g;
            };

            // --- Armadura de exibição (escala player, com braços) ---
            const makeArmor = (x, z) => {
                const g = new THREE.Group();
                g.position.set(x, fy, z);
                // pedestal
                g.add(this._mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.3, 10), M.stone, 0, 0.18, 0));
                // pernas
                for (const sx of [-0.18, 0.18]) {
                    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.85, 8), M.iron);
                    leg.position.set(sx, 0.7, 0);
                    g.add(leg);
                }
                // cintura
                g.add(this._mesh(new THREE.BoxGeometry(0.55, 0.2, 0.35), M.iron, 0, 1.15, 0));
                // torso
                const torso = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 0.4), M.iron);
                torso.position.y = 1.7;
                g.add(torso);
                // ombros
                for (const sx of [-0.4, 0.4]) {
                    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), M.iron);
                    sh.position.set(sx, 2.05, 0);
                    g.add(sh);
                }
                // BRAÇOS
                for (const sx of [-1, 1]) {
                    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.7, 8), M.iron);
                    arm.position.set(sx * 0.52, 1.55, 0);
                    arm.rotation.z = sx * 0.15;
                    g.add(arm);
                    // mão/luva
                    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), M.iron);
                    hand.position.set(sx * 0.58, 1.15, 0);
                    g.add(hand);
                }
                // capacete
                const helm = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), M.iron);
                helm.position.y = 2.35;
                helm.scale.set(1, 1.15, 1.05);
                g.add(helm);
                // viseira
                g.add(this._mesh(new THREE.BoxGeometry(0.32, 0.1, 0.14), M.iron, 0, 2.32, 0.2));
                // crista
                g.add(this._mesh(new THREE.BoxGeometry(0.08, 0.3, 0.2), M.gold, 0, 2.65, 0));
                return g;
            };

            // --- Barril grande ---
            const makeBarrel = (x, z, sc) => {
                const g = new THREE.Group();
                g.position.set(x, fy, z);
                const s = sc || 1.35;
                const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * s, 0.58 * s, 1.25 * s, 14), M.wood);
                body.position.y = 0.65 * s;
                g.add(body);
                for (const yy of [0.28, 0.65, 1.05]) {
                    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.57 * s, 0.04, 6, 16), M.iron);
                    ring.rotation.x = Math.PI / 2;
                    ring.position.y = yy * s;
                    g.add(ring);
                }
                const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * s, 0.5 * s, 0.08 * s, 14), M.woodDark);
                lid.position.y = 1.3 * s;
                g.add(lid);
                return g;
            };

            // === ESPADAS — retas e encaixadas no suporte ===
            const swordZs = [-10, -6, 6, 10];
            for (const z of swordZs) {
                // OESTE
                const wx = -hw + 1.2;
                group.add(this._mesh(new THREE.BoxGeometry(0.16, 0.18, 0.85), M.iron, wx, fy + 2.45, z));
                group.add(this._mesh(new THREE.BoxGeometry(0.12, 0.08, 0.08), M.iron, wx + 0.12, fy + 2.7, z - 0.25));
                group.add(this._mesh(new THREE.BoxGeometry(0.12, 0.08, 0.08), M.iron, wx + 0.12, fy + 2.2, z + 0.25));
                const swW = makeSword(wx + 0.08, fy + 2.45, z);
                swW.rotation.y = Math.PI / 2; // paralela à parede, reta (sem tilt)
                group.add(swW);

                // LESTE
                const ex = hw - 1.2;
                group.add(this._mesh(new THREE.BoxGeometry(0.16, 0.18, 0.85), M.iron, ex, fy + 2.45, z));
                group.add(this._mesh(new THREE.BoxGeometry(0.12, 0.08, 0.08), M.iron, ex - 0.12, fy + 2.7, z - 0.25));
                group.add(this._mesh(new THREE.BoxGeometry(0.12, 0.08, 0.08), M.iron, ex - 0.12, fy + 2.2, z + 0.25));
                const swE = makeSword(ex - 0.08, fy + 2.45, z);
                swE.rotation.y = -Math.PI / 2;
                group.add(swE);
            }

            // === LANÇAS — suporte colado na parede norte ===
            // Face interna da parede ≈ -hd + 0.65; suporte bem junto a ela
            for (let i = 0; i < 6; i++) {
                const x = -7.5 + i * 2.8;
                const wallZ = -hd + 0.68;  // colado na face interna
                // placa de fixação na parede
                group.add(this._mesh(new THREE.BoxGeometry(0.55, 1.5, 0.08), M.iron, x, fy + 1.85, wallZ));
                // ganchos / anéis do rack (um pouco à frente da placa)
                group.add(this._mesh(new THREE.BoxGeometry(0.48, 0.1, 0.12), M.iron, x, fy + 1.2, wallZ + 0.1));
                group.add(this._mesh(new THREE.BoxGeometry(0.48, 0.1, 0.12), M.iron, x, fy + 2.5, wallZ + 0.1));
                group.add(this._mesh(new THREE.BoxGeometry(0.09, 1.4, 0.09), M.iron, x - 0.18, fy + 1.85, wallZ + 0.1));
                group.add(this._mesh(new THREE.BoxGeometry(0.09, 1.4, 0.09), M.iron, x + 0.18, fy + 1.85, wallZ + 0.1));
                // lança vertical encaixada no suporte
                const sp = makeSpear(x, fy + 1.85, wallZ + 0.18);
                group.add(sp);
            }
            // === ARMADURAS maiores ===
            group.add(makeArmor(-9, 5));
            group.add(makeArmor(9, 5));
            group.add(makeArmor(6, -9));

            // === BARRIS maiores ===
            group.add(makeBarrel(-9, 10, 1.4));
            group.add(makeBarrel(-7.2, 10.5, 1.2));
            group.add(makeBarrel(8, 9, 1.45));
            group.add(makeBarrel(9.8, 8.2, 1.25));

            // Caixotes
            for (const p of [[-5, -10], [3, 10]]) {
                group.add(this._mesh(new THREE.BoxGeometry(1.4, 1.1, 1.2), M.wood, p[0], fy + 0.6, p[1]));
                group.add(this._mesh(new THREE.BoxGeometry(1.45, 0.1, 1.25), M.iron, p[0], fy + 0.6, p[1]));
            }

            this._makeChest(1.05, 0, fy, -11, group);
            const light = new THREE.PointLight(0xff8844, 0.45, 12, 2);
            light.position.set(0, fy + 4.5, 0);
            group.add(light);

            this.createTorch(-hw + 0.2, fy + 3.6, 8, group, true, 1, 0);
            this.createTorch(hw - 0.2, fy + 3.6, -8, group, false, -1, 0);
            // Sólidos: armaduras, barris, caixotes, racks
            for (const p of [[-9, 5], [9, 5], [6, -9]]) {
                this._objColliders.push({ x: p[0], z: p[1], radius: 0.85, type: 'armor', floor: 4 });
            }
            for (const p of [[-9, 10], [-7.2, 10.5], [8, 9], [9.8, 8.2]]) {
                this._objColliders.push({ x: p[0], z: p[1], radius: 0.85, type: 'barrel', floor: 4 });
            }
            for (const p of [[-5, -10], [3, 10]]) {
                this._objColliders.push({ x: p[0], z: p[1], halfW: 0.8, halfD: 0.7, type: 'crate', floor: 4 });
            }
            // Racks de lanças na parede norte
            for (let i = 0; i < 6; i++) {
                const x = -7.5 + i * 2.8;
                this._objColliders.push({ x: x, z: -hd + 1.3, halfW: 0.35, halfD: 0.35, type: 'rack', floor: 4 });
            }
        }

        _buildMagicRoom(fy) {
            const group = this._addGroup('magic_room', 5);
            const M = this._mats;
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                const rune = new THREE.Mesh(this._geos.plane, M.magic);
                rune.rotation.x = -Math.PI / 2;
                rune.position.set(Math.cos(a) * 4, fy + 0.2, Math.sin(a) * 4);
                rune.scale.set(0.65, 0.65, 1);
                group.add(rune);
            }
            group.add(this._mesh(this._geos.cyl, M.stoneDark, 0, fy + 0.8, 0, 1.1, 1.4, 1.1));
            const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), M.crystal);
            crystal.position.set(0, fy + 2.3, 0);
            crystal.userData = { type: 'crystal', name: 'Cristal Arcano', baseY: fy + 2.3 };
            group.add(crystal);
            this.collectibles.push(crystal);
            this._anim.push({ type: 'crystal', mesh: crystal, phase: 0, baseY: fy + 2.3 });
            const cLight = new THREE.PointLight(0xa78bfa, 0.75, 11, 2);
            cLight.position.set(0, fy + 2.5, 0);
            group.add(cLight);
            this._anim.push({ type: 'crystalLight', light: cLight, phase: 0 });
            for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
                const px = Math.cos(a) * 8;
                const pz = Math.sin(a) * 8;
                group.add(this._mesh(this._geos.cyl, M.stoneDark, px, fy + 2.5, pz, 0.5, 4.5, 0.5));
                const orb = this._mesh(this._geos.sphere, M.magic, px, fy + 5, pz, 0.3, 0.3, 0.3);
                group.add(orb);
                this._anim.push({ type: 'orb', mesh: orb, phase: a, baseY: fy + 5 });
            }
            this._makeChest(1.0, -7, fy, 8, group);
            // Sólidos: altar central + colunas
            this._objColliders.push({ x: 0, z: 0, radius: 1.3, type: 'altar', floor: 5 });
            for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
                const px = Math.cos(a) * 8;
                const pz = Math.sin(a) * 8;
                this._objColliders.push({ x: px, z: pz, radius: 0.7, type: 'column', floor: 5 });
            }
        }

        _buildBossRoom(fy) {
            const group = this._addGroup('boss_king', 6);
            const M = this._mats;
            const hw = this.cfg.hallW;
            const hd = this.cfg.hallD;

            // Plataforma circular sólida (topo em fy+0.40 — getTerrainHeight alinhado)
            group.add(this._mesh(new THREE.CylinderGeometry(9.0, 9.4, 0.42, 24), M.stone, 0, fy + 0.21, 0));
            // Borda elevada da plataforma
            group.add(this._mesh(new THREE.CylinderGeometry(9.15, 9.15, 0.18, 24), M.stoneDark, 0, fy + 0.48, 0));

            // Estrutura elevada (degraus sólidos — player sobe via getTerrainHeight)
            group.add(this._mesh(new THREE.BoxGeometry(7.6, 0.55, 5.0), M.stoneWorn, 0, fy + 0.45, -5.3));
            group.add(this._mesh(new THREE.BoxGeometry(6.0, 0.5, 4.0), M.stone, 0, fy + 0.95, -5.5));
            group.add(this._mesh(new THREE.BoxGeometry(4.8, 0.45, 3.2), M.stoneDark, 0, fy + 1.4, -5.7));
            group.add(this._mesh(new THREE.BoxGeometry(4.0, 0.35, 2.4), M.stone, 0, fy + 1.7, -6.0));

            // Trono real detalhado (em cima do pedestal)
            const throne = new THREE.Group();
            throne.position.set(0, fy + 1.9, -6.1);
            // assento
            throne.add(this._mesh(new THREE.BoxGeometry(2.2, 0.35, 1.5), M.wood, 0, 0.2, 0.1));
            // encosto alto
            throne.add(this._mesh(new THREE.BoxGeometry(2.4, 3.2, 0.35), M.woodDark, 0, 1.9, -0.55));
            // braços
            for (const sx of [-1.1, 1.1]) {
                throne.add(this._mesh(new THREE.BoxGeometry(0.3, 1.0, 1.3), M.woodDark, sx, 0.7, 0));
                // topo do braço dourado
                throne.add(this._mesh(new THREE.SphereGeometry(0.12, 8, 6), M.gold, sx, 1.25, 0.5));
            }
            // ornamentos do encosto
            throne.add(this._mesh(new THREE.BoxGeometry(2.6, 0.2, 0.4), M.gold, 0, 3.5, -0.55));
            throne.add(this._mesh(new THREE.BoxGeometry(0.25, 0.8, 0.2), M.gold, -0.7, 3.0, -0.55));
            throne.add(this._mesh(new THREE.BoxGeometry(0.25, 0.8, 0.2), M.gold, 0.7, 3.0, -0.55));
            // almofada
            throne.add(this._mesh(new THREE.BoxGeometry(1.8, 0.15, 1.2), M.banner, 0, 0.42, 0.15));
            group.add(throne);

            // Coroa dourada detalhada (acima / no trono)
            const crown = new THREE.Group();
            crown.position.set(0, fy + 6.0, -6.5);
            const band = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 16), M.gold);
            band.rotation.x = Math.PI / 2;
            crown.add(band);
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 5), M.gold);
                spike.position.set(Math.cos(a) * 0.28, 0.18, Math.sin(a) * 0.28);
                crown.add(spike);
                if (i % 2 === 0) {
                    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), M.crystal);
                    gem.position.set(Math.cos(a) * 0.28, 0.05, Math.sin(a) * 0.28);
                    crown.add(gem);
                }
            }
            group.add(crown);

            // 2 estandartes com poste tocando o chão + bandeira
            for (const sx of [-6.5, 6.5]) {
                const poleH = 5.5;
                // poste do chão até o topo
                group.add(this._mesh(
                    new THREE.CylinderGeometry(0.07, 0.09, poleH, 8),
                    M.iron, sx, fy + poleH * 0.5, -6.5
                ));
                // base do poste
                group.add(this._mesh(
                    new THREE.CylinderGeometry(0.2, 0.25, 0.15, 8),
                    M.iron, sx, fy + 0.1, -6.5
                ));
                // ponteira
                group.add(this._mesh(
                    new THREE.ConeGeometry(0.1, 0.25, 6),
                    M.gold, sx, fy + poleH + 0.1, -6.5
                ));
                // bandeira (tecido) — topo do poste até ~meio
                const flagH = 2.6;
                const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, flagH, 4, 6), M.banner);
                flag.position.set(sx + Math.sign(sx) * 0.85, fy + poleH - flagH * 0.5 - 0.2, -6.5);
                // leve ondulação nas bordas inferiores
                const pos = flag.geometry.attributes.position;
                for (let i = 0; i < pos.count; i++) {
                    const y = pos.getY(i);
                    const x = pos.getX(i);
                    if (y < 0) {
                        pos.setZ(i, Math.sin(x * 3 + y) * 0.08 * (1 + y / (flagH * 0.5)));
                    }
                }
                pos.needsUpdate = true;
                flag.geometry.computeVertexNormals();
                group.add(flag);
            }

            // Runas no chão
            for (let i = 0; i < 5; i++) {
                const a = (i / 5) * Math.PI * 2;
                const rune = new THREE.Mesh(
                    this._geos.plane,
                    new THREE.MeshStandardMaterial({
                        color: 0x7f1d1d, emissive: 0x450a0a, emissiveIntensity: 0.45,
                        transparent: true, opacity: 0.7, side: THREE.DoubleSide
                    })
                );
                rune.rotation.x = -Math.PI / 2;
                rune.position.set(Math.cos(a) * 5, fy + 0.38, Math.sin(a) * 5);
                rune.scale.set(0.7, 0.7, 1);
                group.add(rune);
            }

            // 2 estruturas laterais de pedra — do chão até o teto
            const ceilH = FLOOR_H - 0.6; // ~8.9
            for (const sx of [-7.5, 7.5]) {
                const side = new THREE.Group();
                // base larga
                side.add(this._mesh(new THREE.BoxGeometry(2.4, 0.55, 2.4), M.stoneDark, 0, 0.28, 0));
                // corpo principal (pilastra)
                side.add(this._mesh(new THREE.BoxGeometry(1.7, ceilH - 1.4, 1.7), M.stone, 0, (ceilH - 1.4) * 0.5 + 0.55, 0));
                // faixas decorativas
                for (const by of [2.2, 4.5, 6.8]) {
                    if (by < ceilH - 0.8) {
                        side.add(this._mesh(new THREE.BoxGeometry(2.0, 0.28, 2.0), M.stoneWorn, 0, by, 0));
                    }
                }
                // capitel sob o teto
                side.add(this._mesh(new THREE.BoxGeometry(2.3, 0.4, 2.3), M.stoneLight || M.stone, 0, ceilH - 0.55, 0));
                side.add(this._mesh(new THREE.BoxGeometry(2.6, 0.25, 2.6), M.stoneDark, 0, ceilH - 0.25, 0));
                // nicho com runa
                const niche = this._mesh(new THREE.BoxGeometry(0.9, 1.4, 0.15), M.stoneDark, Math.sign(sx) * -0.9, 3.5, 0);
                side.add(niche);
                const rune = new THREE.Mesh(
                    this._geos.plane,
                    new THREE.MeshStandardMaterial({
                        color: 0x7f1d1d, emissive: 0x450a0a, emissiveIntensity: 0.5,
                        transparent: true, opacity: 0.75, side: THREE.DoubleSide
                    })
                );
                rune.position.set(Math.sign(sx) * -0.98, 3.5, 0);
                rune.rotation.y = Math.sign(sx) > 0 ? -Math.PI / 2 : Math.PI / 2;
                rune.scale.set(0.55, 0.9, 1);
                side.add(rune);

                side.position.set(sx, fy, 3);
                group.add(side);
            }

            // Tochas nas paredes (coladas)
            this.createTorch(-hw + 0.15, fy + 3.6, -2, group, true, 1, 0);
            this.createTorch(hw - 0.15, fy + 3.6, -2, group, false, -1, 0);
            this.createTorch(-hw + 0.15, fy + 3.6, 5, group, false, 1, 0);
            this.createTorch(hw - 0.15, fy + 3.6, 5, group, true, -1, 0);

            const bossLight = new THREE.PointLight(0x7f1d1d, 0.7, 15, 2);
            bossLight.position.set(0, fy + 5.5, 0);
            group.add(bossLight);
            this._makeChest(1.25, 0, fy, 8, group);
            // Sólidos: degraus/trono + estandartes + colunas
            this._objColliders.push({ x: 0, z: -5.3, halfW: 4.0, halfD: 2.8, type: 'dais', floor: 6 });
            this._objColliders.push({ x: 0, z: -6.1, radius: 1.6, type: 'throne', floor: 6 });
            for (const sx of [-6.5, 6.5]) {
                this._objColliders.push({ x: sx, z: -6.5, radius: 0.35, type: 'pole', floor: 6 });
            }
            for (const sx of [-7.5, 7.5]) {
                this._objColliders.push({ x: sx, z: 3, halfW: 1.15, halfD: 1.15, type: 'pillar', floor: 6 });
            }
        }

        _setupAtmosphere() {
            this.scene.fog = new THREE.FogExp2(0x0c0a09, 0.016);
            this.scene.background = new THREE.Color(0x0a0908);
        }

        /**
         * colliders = objetos + paredes do andar ativo + portas de teleporte.
         */
        _refreshColliders() {
            const fl = this._playerFloor;
            const floorDoors = this._doorColliders.filter(d => d.floor === fl);
            const floorWalls = this._wallColliders.filter(c => c.floor === fl);
            const floorObjs = this._objColliders.filter(c => c.floor === fl);
            this.colliders = floorObjs.concat(floorWalls).concat(floorDoors);
        }

        getTeleportDoors() {
            return this._doorColliders.filter(d => d.floor === this._playerFloor);
        }

        /** Porta sul do 1º andar → volta ao pátio (mapa3). Zona à frente da porta (dentro do hall). */
        getExitDoorPoint() {
            if (this._playerFloor !== 1) return null;
            const hd = this.cfg.hallD;
            return {
                x: 0,
                z: hd - 2.2,
                radius: 2.4,
                label: 'Sair do Keep [E]',
                type: 'castle_exit_door'
            };
        }

        getInteriorSpawns() {
            return [
                { x: -5, z: 4, type: 'skeleton' },
                { x: 4, z: -6, type: 'skeleton' },
                { x: -4, z: 5, type: 'skeleton' },
                { x: 5, z: -4, type: 'skeleton' },
                { x: 0, z: 2, type: 'skeleton' },
                { x: -3, z: 6, type: 'skeleton' },
                { x: 3, z: -8, type: 'skeleton' }
            ];
        }

        getEntrySpawn() {
            return { x: 0, z: this.cfg.hallD - 4, y: F[1] };
        }

        update(time) {
            this._updSkip++;
            if (this._updSkip < 2) return;
            this._updSkip = 0;

            // Sincroniza andar com a altura real do jogador
            let floorChanged = false;
            try {
                if (typeof Game !== 'undefined' && Game.player && Game.player.position) {
                    const newFloor = this._floorFromY(Game.player.position.y);
                    if (newFloor !== this._playerFloor) {
                        this._playerFloor = newFloor;
                        floorChanged = true;
                    }
                }
            } catch (e) {}

            if (floorChanged) {
                this._refreshColliders();
            }

            for (let i = 0; i < this._anim.length; i++) {
                const a = this._anim[i];
                if (a.type === 'torch') {
                    if (a.mesh && a.mesh.material) {
                        a.mesh.material.emissiveIntensity = 0.75 + Math.sin(time * 5 + a.phase) * 0.35;
                    }
                    if (a.light) a.light.intensity = 0.5 + Math.sin(time * 4 + a.phase) * 0.18;
                } else if (a.type === 'crystal' && a.mesh) {
                    a.mesh.rotation.y = time * 1.3;
                    a.mesh.position.y = a.baseY + Math.sin(time * 2) * 0.15;
                } else if (a.type === 'crystalLight' && a.light) {
                    a.light.intensity = 0.6 + Math.sin(time * 2.5) * 0.18;
                } else if (a.type === 'orb' && a.mesh) {
                    a.mesh.position.y = a.baseY + Math.sin(time * 2 + a.phase) * 0.1;
                } else if (a.type === 'portal' && a.mesh && a.mesh.material) {
                    a.mesh.material.emissiveIntensity = 0.5 + Math.sin(time * 3 + a.phase) * 0.25;
                    a.mesh.material.opacity = 0.45 + Math.sin(time * 2.2 + a.phase) * 0.12;
                }
            }

            for (let i = 0; i < this.chests.length; i++) {
                const ch = this.chests[i];
                if (!ch || !ch.userData || ch.userData.opened) continue;
                const base = ch.userData.baseY != null ? ch.userData.baseY : ch.position.y;
                ch.position.y = base + Math.sin(time * 1.5 + i) * 0.03;
            }
        }

        clampPosition(pos) {
            const b = this.cfg.bound;
            pos.x = Math.max(-b, Math.min(b, pos.x));
            pos.z = Math.max(-b, Math.min(b, pos.z));
            return pos;
        }

        dispose() {
            const disposeMesh = function (obj) {
                if (!obj) return;
                if (obj.geometry) obj.geometry.dispose();
                if (obj.material) {
                    if (Array.isArray(obj.material)) obj.material.forEach(function (m) { m.dispose(); });
                    else obj.material.dispose();
                }
            };
            if (this.terrainMesh) {
                this.scene.remove(this.terrainMesh);
                disposeMesh(this.terrainMesh);
                this.terrainMesh = null;
            }
            for (let i = 0; i < this._groups.length; i++) {
                const g = this._groups[i];
                this.scene.remove(g);
                if (g.traverse) g.traverse(disposeMesh);
                else disposeMesh(g);
            }
            this._groups.length = 0;
            for (let i = 0; i < this.collectibles.length; i++) {
                this.scene.remove(this.collectibles[i]);
                disposeMesh(this.collectibles[i]);
            }
            this.collectibles.length = 0;
            this.chests.length = 0;
            this.colliders.length = 0;
            this._objColliders.length = 0;
            this._doorColliders.length = 0;
            this._wallColliders.length = 0;
            this._embers = [];
            this._anim = [];
            this._loadedFloors = {};
            this._loadingFloor = null;
            this._activeFloor = null;
            if (this._mats) {
                const vals = Object.keys(this._mats);
                for (let i = 0; i < vals.length; i++) {
                    try { this._mats[vals[i]].dispose(); } catch (e) {}
                }
                this._mats = null;
            }
            if (this._textures) {
                for (let i = 0; i < this._textures.length; i++) {
                    try { this._textures[i].dispose(); } catch (e) {}
                }
                this._textures = null;
            }
            if (this._geos) {
                const vals = Object.keys(this._geos);
                for (let i = 0; i < vals.length; i++) {
                    try { this._geos[vals[i]].dispose(); } catch (e) {}
                }
                this._geos = null;
            }
            this._built = false;
        }
    }

    global.WorldCastleInterior = WorldCastleInterior;
})(typeof window !== 'undefined' ? window : globalThis);
