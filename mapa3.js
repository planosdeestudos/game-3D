/**
 * mapa3.js — Castelo Abandonado (área 3)
 * Ruínas sombrias, pátio, torres e hordas de esqueletos.
 *
 * Depende de: THREE (global)
 * API:
 *   const world3 = new WorldMap3(scene, options);
 *   await world3.build(onProgress);
 *   world3.getTerrainHeight(x, z);
 *   world3.update(time);
 *   world3.dispose();
 *   world3.getCastleSpawns(); // posições de esqueletos
 *   Saída: portão sul da muralha (sem portal)
 */
(function (global) {
    'use strict';

    const DEFAULTS = {
        mapSize: 220,
        segments: 96,       // mais vértices para as margens do lago
        waterLevel: -2.5,
        bound: 95,
        /** Muralha (mesmo estilo do mapa2 / Vale Selvagem) */
        wallRadius: 88,
        wallHeight: 12,
        wallThickness: 3.6,
        wallSegments: 48,   // menos segmentos de muralha (era 88)
        // Portão de saída (sul) — volta à vila / mapa anterior
        gateWidth: 14,
        gateAngle: Math.PI, // sul (-Z)
        treeCount: 14,      // menos árvores
        rockCount: 16
    };

    /** Lago em anel ao redor do castelo + ponte de madeira até o plateau (eixo sul, do portão) */
    const LAKE = {
        inner: 40,          // raio da borda interna do leito
        outer: 50,          // raio da borda externa do leito
        floor: -1.4,        // profundidade do leito
        plateauEdgeY: 1.9,  // altura do plateau onde começa a margem interna
        water: 0.0,         // nível da água
        bridgeHalfW: 2.0,   // meia largura da ponte
        bridgeZIn: -34,     // extremo da ponte no plateau
        bridgeZOut: -57,    // extremo da ponte na margem externa
        bridgeYIn: 1.9      // altura do tabuleiro no plateau
    };

    const _dummy = new THREE.Object3D();

    class WorldMap3 {
        /**
         * @param {THREE.Scene} scene
         * @param {object} [options]
         */
        constructor(scene, options = {}) {
            if (!scene) throw new Error('[WorldMap3] scene é obrigatória');

            this.scene = scene;
            this.cfg = Object.assign({}, DEFAULTS, options);

            this.colliders = [];
            this.collectibles = [];
            this.chests = [];
            this.boats = [];

            this.terrainMesh = null;
            this.waterMesh = null;
            this._instanced = [];
            this._groups = [];
            this._embers = [];
            this._fogParticles = [];
            this._built = false;
        }

        // =====================================================================
        // ALTURA — planalto rochoso com pátio do castelo no centro
        // =====================================================================
        getTerrainHeight(x, z) {
            const dist = Math.hypot(x, z);

            // Ponte: tabuleiro em rampa do plateau até a margem externa do lago
            if (Math.abs(x) <= LAKE.bridgeHalfW && z <= LAKE.bridgeZIn && z >= LAKE.bridgeZOut) {
                const t = (LAKE.bridgeZIn - z) / (LAKE.bridgeZIn - LAKE.bridgeZOut);
                return LAKE.bridgeYIn + (this._landHeight(0, LAKE.bridgeZOut) - LAKE.bridgeYIn) * t;
            }

            // Lago em anel: margem interna, leito e margem externa
            if (dist > LAKE.inner - 4 && dist < LAKE.outer + 5) {
                if (dist < LAKE.inner) {
                    const t = (dist - (LAKE.inner - 4)) / 4;
                    const s = t * t * (3 - 2 * t);
                    return LAKE.plateauEdgeY + (LAKE.floor - LAKE.plateauEdgeY) * s;
                }
                if (dist <= LAKE.outer) {
                    return LAKE.floor + Math.sin(x * 0.7 + z * 0.5) * 0.12;
                }
                const t = (dist - LAKE.outer) / 5;
                const s = t * t * (3 - 2 * t);
                return LAKE.floor + (this._landHeight(x, z) - LAKE.floor) * s;
            }

            return this._landHeight(x, z);
        }

        /** Altura do terreno fora do lago (pátio, plateau e encosta). */
        _landHeight(x, z) {
            const dist = Math.hypot(x, z);

            // Pátio interno do castelo (quase plano)
            if (dist < 22) return 2.4;

            // Plataforma do castelo
            if (dist < 38) {
                const t = (dist - 22) / 16;
                return 2.4 - t * 0.6 + Math.sin(x * 0.4) * 0.08;
            }

            // Encosta rochosa
            let h = 1.6;
            h += Math.sin(x * 0.04) * 1.4 + Math.cos(z * 0.035) * 1.1;
            h += Math.sin(x * 0.09 + z * 0.07) * 0.7;

            // Elevação nas bordas
            if (dist > 70) {
                h += (dist - 70) * 0.15;
            }

            return Math.max(-1.5, h);
        }

        /** Área do lago e da ponte (árvores e pedras não nascem aqui). */
        _inLake(x, z) {
            const r = Math.hypot(x, z);
            if (r > LAKE.inner - 5 && r < LAKE.outer + 6) return true;
            return Math.abs(x) < LAKE.bridgeHalfW + 3 && z < -20 && z > LAKE.bridgeZOut - 4;
        }

        // =====================================================================
        // BUILD
        // =====================================================================
        async build(onProgress) {
            const progress = async (pct, msg) => {
                if (typeof onProgress === 'function') await onProgress(pct, msg);
            };

            await progress(5, 'Erguendo o Castelo Abandonado...');
            await this._buildTerrain();

            await progress(18, 'Muralhas exteriores...');
            await this._buildPerimeterWalls();

            await progress(35, 'Keep e torres ruídas...');
            await this._buildCastle();

            await progress(55, 'Pátio, ossos e túmulos...');
            await this._buildCourtyardDetails();

            await progress(70, 'Árvores mortas e rochas...');
            await this._buildDeadTrees();
            await this._buildRocks();

            await progress(85, 'Baús de tesouro...');
            this._initCollectibles();

            await progress(95, 'Atmosfera sombria...');
            this._setupAtmosphere();

            this._built = true;
            await progress(100, 'Castelo Abandonado pronto');
        }

        async _buildTerrain() {
            const { mapSize, segments } = this.cfg;
            const geo = new THREE.PlaneGeometry(mapSize, mapSize, segments, segments);
            geo.rotateX(-Math.PI / 2);

            const pos = geo.attributes.position;
            const colors = [];

            const cStone = new THREE.Color(0x4b5563);
            const cDark = new THREE.Color(0x1f2937);
            const cMoss = new THREE.Color(0x3f4f3a);
            const cAsh = new THREE.Color(0x6b7280);

            for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i);
                const z = pos.getZ(i);
                const y = this.getTerrainHeight(x, z);
                pos.setY(i, y);

                const dist = Math.hypot(x, z);
                let c;
                if (dist < 22) {
                    c = cStone.clone().lerp(cAsh, 0.4 + Math.random() * 0.2);
                } else if (y < 0.5) {
                    c = cDark.clone();
                } else if (Math.random() < 0.15) {
                    c = cMoss.clone();
                } else {
                    c = cStone.clone().lerp(cDark, Math.random() * 0.45);
                }
                colors.push(c.r, c.g, c.b);
            }

            geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            geo.computeVertexNormals();

            const mat = new THREE.MeshStandardMaterial({
                vertexColors: true,
                roughness: 0.92,
                metalness: 0.05,
                flatShading: false
            });

            this.terrainMesh = new THREE.Mesh(geo, mat);
            this.terrainMesh.receiveShadow = true;
            this.terrainMesh.name = 'terrain_map3';
            this.scene.add(this.terrainMesh);

            this._buildLakeAndBridge();
        }

        /**
         * Muralha perimetral — mesmo estilo do mapa2 (Vale Selvagem):
         * segmentos alinhados ao topo, base, parapeito, ameias, torres
         * a cada 8 segmentos, portão com pilares, portas de madeira e tochas.
         */
        async _buildPerimeterWalls() {
            const {
                wallRadius: R,
                wallHeight: H,
                wallThickness: T,
                wallSegments,
                gateWidth,
                gateAngle
            } = this.cfg;

            const segments = Math.max(wallSegments || 64, 80);
            const gw = Math.max(0, gateWidth || 0);
            const gateHalfAngle = gw > 0.5 ? (gw * 0.5) / R : 0;

            this.cfg.gateHalfAngle = gateHalfAngle;
            this.cfg.wallInnerR = R - T * 0.55;
            this.cfg.wallOuterR = R + T * 0.55;

            const brickTex = this._createOldBrickTexture(256);
            const woodTex = this._createWoodDoorTexture(128);
            const wallMat = new THREE.MeshStandardMaterial({
                map: brickTex, bumpMap: brickTex, bumpScale: 0.04,
                color: 0xb0a090, roughness: 0.92, metalness: 0.06
            });
            const trimMat = new THREE.MeshStandardMaterial({
                map: brickTex, bumpMap: brickTex, bumpScale: 0.03,
                color: 0x8a7a6a, roughness: 0.88, metalness: 0.08
            });
            const woodMat = new THREE.MeshStandardMaterial({
                map: woodTex, bumpMap: woodTex, bumpScale: 0.035,
                color: 0xa08060, roughness: 0.82, metalness: 0.04
            });

            const wallGroup = new THREE.Group();
            wallGroup.name = 'perimeter_wall_map3';

            const arcLen = (2 * Math.PI * R) / segments;
            const segLen = arcLen * 1.28;

            // 1) Amostrar terreno no anel → topo único alinhado
            let maxGround = -Infinity;
            let minGround = Infinity;
            const samples = [];
            for (let i = 0; i < segments; i++) {
                const amid = ((i + 0.5) / segments) * Math.PI * 2;
                let da = amid - gateAngle;
                while (da > Math.PI) da -= Math.PI * 2;
                while (da < -Math.PI) da += Math.PI * 2;
                const inGate = Math.abs(da) < gateHalfAngle;
                const x = Math.sin(amid) * R;
                const z = Math.cos(amid) * R;
                const gY = this.getTerrainHeight(x, z);
                samples.push({ i, amid, x, z, gY, inGate, da });
                if (!inGate) {
                    if (gY > maxGround) maxGround = gY;
                    if (gY < minGround) minGround = gY;
                }
            }
            if (!isFinite(maxGround)) maxGround = 2;
            if (!isFinite(minGround)) minGround = maxGround;
            // Topo fixo: ponto mais alto do terreno + altura da muralha
            const crestY = maxGround + H;
            const capY = crestY + 0.22;
            const merlonY = crestY + 0.95;

            for (const s of samples) {
                if (s.inGate) continue;

                const { x, z, gY: groundY, amid: rotY, i } = s;
                // Altura local: do chão até o topo alinhado (enterra um pouco no solo)
                const embed = 0.8;
                const localH = Math.max(H * 0.55, crestY - groundY + embed);
                const blockCenterY = groundY - embed + localH * 0.5;

                const block = new THREE.Mesh(new THREE.BoxGeometry(segLen, localH, T), wallMat);
                block.position.set(x, blockCenterY, z);
                block.rotation.y = rotY;
                block.castShadow = true;
                block.receiveShadow = true;
                wallGroup.add(block);

                // Base no chão
                // Base alinhada em altura fixa (não segue o desnível do terreno)
                const baseH = 1.35;
                const base = new THREE.Mesh(
                    new THREE.BoxGeometry(segLen * 1.06, baseH, T + 1.5),
                    trimMat
                );
                base.position.set(x, minGround + baseH * 0.5, z);
                base.rotation.y = rotY;
                base.castShadow = true;
                base.receiveShadow = true;
                wallGroup.add(base);

                // Parapeito no topo alinhado
                const cap = new THREE.Mesh(
                    new THREE.BoxGeometry(segLen * 1.02, 0.5, T + 0.8),
                    trimMat
                );
                cap.position.set(x, capY, z);
                cap.rotation.y = rotY;
                cap.castShadow = true;
                wallGroup.add(cap);

                if (i % 3 === 0) {
                    const merlon = new THREE.Mesh(
                        new THREE.BoxGeometry(segLen * 0.42, 1.25, T * 0.95),
                        wallMat
                    );
                    merlon.position.set(x, merlonY, z);
                    merlon.rotation.y = rotY;
                    // sem sombra em ameias (ganho de FPS)
                    wallGroup.add(merlon);
                }

                if (i % 12 === 0) {
                    const towerTop = crestY + 5.5;
                    const towerH = towerTop - groundY + 0.5;
                    const tower = new THREE.Mesh(
                        new THREE.CylinderGeometry(T * 1.2, T * 1.35, towerH, 8),
                        wallMat
                    );
                    tower.position.set(x, groundY - 0.3 + towerH * 0.5, z);
                    tower.castShadow = true;
                    wallGroup.add(tower);

                    const roof = new THREE.Mesh(
                        new THREE.ConeGeometry(T * 1.65, 2.4, 8),
                        new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.75 })
                    );
                    roof.position.set(x, towerTop + 1.1, z);
                    roof.castShadow = true;
                    wallGroup.add(roof);
                }

                this.colliders.push({
                    x, z,
                    radius: Math.max(T * 0.9, arcLen * 0.65),
                    type: 'wall'
                });
                const a2 = (i / segments) * Math.PI * 2;
                let da2 = a2 - gateAngle;
                while (da2 > Math.PI) da2 -= Math.PI * 2;
                while (da2 < -Math.PI) da2 += Math.PI * 2;
                if (Math.abs(da2) >= gateHalfAngle) {
                    this.colliders.push({
                        x: Math.sin(a2) * R,
                        z: Math.cos(a2) * R,
                        radius: Math.max(T * 0.9, arcLen * 0.65),
                        type: 'wall'
                    });
                }
            }

            // Portão — sem fresta em cima (mesma lógica da vila / keep)
            if (gateHalfAngle > 0.001) {
                const ax = Math.sin(gateAngle) * R;
                const az = Math.cos(gateAngle) * R;
                const gyCenter = this.getTerrainHeight(ax, az);
                const doorH = Math.min(H * 0.72, Math.max(4.2, crestY - gyCenter - 2.4));
                const doorTopY = gyCenter + doorH;

                for (const side of [-1, 1]) {
                    const a = gateAngle + side * gateHalfAngle;
                    const gx = Math.sin(a) * R;
                    const gz = Math.cos(a) * R;
                    const gy = this.getTerrainHeight(gx, gz);

                    const pillarTop = crestY + 3.2;
                    const pillarH = pillarTop - gy + 0.4;
                    const pillar = new THREE.Mesh(
                        new THREE.BoxGeometry(T * 1.9, pillarH, T * 1.9),
                        trimMat
                    );
                    pillar.position.set(gx, gy - 0.2 + pillarH * 0.5, gz);
                    pillar.castShadow = true;
                    wallGroup.add(pillar);

                    // Folhas fechadas até o lintol
                    const leafH = doorH - 0.15;
                    const along = side * (gw * 0.245);
                    const door = new THREE.Mesh(
                        new THREE.BoxGeometry(0.4, leafH, gw * 0.48),
                        woodMat
                    );
                    door.position.set(
                        Math.sin(gateAngle) * (R - 0.15) + Math.cos(gateAngle) * along,
                        gyCenter + leafH * 0.5,
                        Math.cos(gateAngle) * (R - 0.15) - Math.sin(gateAngle) * along
                    );
                    door.rotation.y = gateAngle;
                    door.castShadow = true;
                    wallGroup.add(door);

                    const band = new THREE.Mesh(
                        new THREE.BoxGeometry(0.45, 0.12, gw * 0.46),
                        new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.45, metalness: 0.7 })
                    );
                    band.position.set(
                        Math.sin(gateAngle) * (R - 0.05) + Math.cos(gateAngle) * along,
                        gyCenter + leafH * 0.4,
                        Math.cos(gateAngle) * (R - 0.05) - Math.sin(gateAngle) * along
                    );
                    band.rotation.y = gateAngle;
                    wallGroup.add(band);

                    this.colliders.push({
                        x: gx, z: gz, radius: T * 1.25, type: 'wall_pillar'
                    });
                }

                // Lintol acima das folhas
                const lintel = new THREE.Mesh(
                    new THREE.BoxGeometry(gw + 3.5, 0.9, T * 1.6),
                    trimMat
                );
                lintel.position.set(ax, doorTopY + 0.35, az);
                lintel.rotation.y = gateAngle;
                lintel.castShadow = true;
                wallGroup.add(lintel);

                // Pedra contínua do vão até o crest (fecha a brecha)
                const topBandH = Math.max(0.5, crestY - doorTopY - 0.2);
                if (topBandH > 0.2) {
                    const topBand = new THREE.Mesh(
                        new THREE.BoxGeometry(gw + 2.5, topBandH, T * 1.05),
                        wallMat
                    );
                    topBand.position.set(ax, doorTopY + 0.7 + topBandH * 0.5, az);
                    topBand.rotation.y = gateAngle;
                    topBand.castShadow = true;
                    topBand.receiveShadow = true;
                    wallGroup.add(topBand);
                }

                // Cap alinhado à muralha
                const gateCap = new THREE.Mesh(
                    new THREE.BoxGeometry(gw + 4, 0.5, T + 0.8),
                    trimMat
                );
                gateCap.position.set(ax, capY, az);
                gateCap.rotation.y = gateAngle;
                gateCap.castShadow = true;
                wallGroup.add(gateCap);

                for (const side of [-1, 1]) {
                    const a = gateAngle + side * gateHalfAngle * 0.55;
                    const tx = Math.sin(a) * R;
                    const tz = Math.cos(a) * R;
                    const torch = new THREE.Mesh(
                        new THREE.SphereGeometry(0.3, 8, 6),
                        new THREE.MeshStandardMaterial({
                            color: 0xa78bfa,
                            emissive: 0x7c3aed,
                            emissiveIntensity: 1.0
                        })
                    );
                    torch.position.set(tx, doorTopY + 0.8, tz);
                    wallGroup.add(torch);
                }

                this._addGateSign(wallGroup, {
                    text: 'VILA',
                    subtitle: 'SAÍDA',
                    color: '#86efac',
                    angle: gateAngle,
                    radius: R,
                    y: crestY + 2.6
                });
            }

            this.scene.add(wallGroup);
            this._groups.push(wallGroup);
        }

        _addGateSign(parent, opts) {
            const text = String(opts.text || '');
            const subtitle = String(opts.subtitle || 'DESTINO');
            const color = opts.color || '#fbbf24';
            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 128;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = 'rgba(12,10,8,0.92)';
            ctx.fillRect(0, 0, 512, 128);
            ctx.strokeStyle = color;
            ctx.lineWidth = 6;
            ctx.strokeRect(8, 8, 496, 112);
            ctx.font = 'bold 22px sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(subtitle, 256, 36);
            ctx.font = 'bold 48px sans-serif';
            ctx.fillStyle = color;
            ctx.fillText(text, 256, 82);
            const tex = new THREE.CanvasTexture(canvas);
            tex.minFilter = THREE.LinearFilter;
            const mat = new THREE.MeshBasicMaterial({
                map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide
            });
            const a = opts.angle || 0;
            const R = opts.radius || 100;
            const y = opts.y != null ? opts.y : 10;
            for (const inward of [true, false]) {
                const mesh = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), mat);
                const offset = inward ? -3.2 : 3.2;
                mesh.position.set(Math.sin(a) * (R + offset), y, Math.cos(a) * (R + offset));
                mesh.rotation.y = a + (inward ? Math.PI : 0);
                mesh.renderOrder = 5;
                parent.add(mesh);
            }
        }


        /** Textura de tijolos antigos para o castelo */
        _createOldBrickTexture(size = 128) {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#3d3832';
            ctx.fillRect(0, 0, size, size);
            const brickW = 34, brickH = 15, mortar = 3;
            for (let row = 0; row < size / brickH + 1; row++) {
                const offset = (row % 2) * (brickW / 2);
                for (let col = -1; col < size / brickW + 2; col++) {
                    const bx = col * brickW + offset;
                    const by = row * brickH;
                    const shade = 0.6 + Math.random() * 0.45;
                    const r = Math.floor((95 + Math.random() * 45) * shade);
                    const g = Math.floor((72 + Math.random() * 28) * shade);
                    const b = Math.floor((58 + Math.random() * 22) * shade);
                    ctx.fillStyle = `rgb(${r},${g},${b})`;
                    ctx.fillRect(bx + mortar / 2, by + mortar / 2, brickW - mortar, brickH - mortar);
                    if (Math.random() > 0.5) {
                        ctx.fillStyle = `rgba(15,10,8,${0.1 + Math.random() * 0.2})`;
                        ctx.fillRect(bx + 4 + Math.random() * 8, by + 3, 6 + Math.random() * 10, 3);
                    }
                    ctx.fillStyle = `rgba(200,170,130,${0.05 + Math.random() * 0.06})`;
                    ctx.fillRect(bx + mortar / 2, by + mortar / 2, brickW - mortar, 1.5);
                }
            }
            // ruído omitido (performance)
            const tex = new THREE.CanvasTexture(canvas);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(2.5, 1.6);
            tex.anisotropy = 4;
            return tex;
        }

        _createRoofSlateTexture(size = 128) {
            const canvas = document.createElement('canvas');
            canvas.width = size; canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#1c1917';
            ctx.fillRect(0, 0, size, size);
            for (let y = 0; y < size; y += 10) {
                for (let x = 0; x < size; x += 18) {
                    const off = (Math.floor(y / 10) % 2) * 9;
                    const sh = 30 + Math.random() * 40;
                    ctx.fillStyle = `rgb(${sh},${sh + 4},${sh + 8})`;
                    ctx.fillRect(x + off + 1, y + 1, 16, 8);
                }
            }
            const tex = new THREE.CanvasTexture(canvas);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(3, 2);
            return tex;
        }

        _createWoodDoorTexture(size = 128) {
            const canvas = document.createElement('canvas');
            canvas.width = size; canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#2a1a10';
            ctx.fillRect(0, 0, size, size);
            const pw = size / 5;
            for (let i = 0; i < 5; i++) {
                const sh = 0.7 + Math.random() * 0.35;
                ctx.fillStyle = `rgb(${Math.floor(70 * sh)},${Math.floor(42 * sh)},${Math.floor(22 * sh)})`;
                ctx.fillRect(i * pw + 1, 0, pw - 2, size);
                ctx.strokeStyle = 'rgba(20,10,5,0.35)';
                for (let y = 0; y < size; y += 7) {
                    ctx.beginPath();
                    ctx.moveTo(i * pw + 3, y);
                    ctx.lineTo(i * pw + pw - 3, y + (Math.random() - 0.5) * 3);
                    ctx.stroke();
                }
            }
            const tex = new THREE.CanvasTexture(canvas);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(1, 2);
            return tex;
        }

        /**
         * Lago em anel (água escura), margens com colisão e ponte de madeira
         * do lado sul (eixo do portão) até o plateau do castelo.
         * Texturas procedurais: tábuas com veios, pedra irregular e água ondulada.
         */
        _buildLakeAndBridge() {
            this._lakeMeshes = [];
            const keep = (m) => { this.scene.add(m); this._lakeMeshes.push(m); return m; };
            const seed = (v) => () => { v = (v * 16807) % 2147483647; return v / 2147483647; };
            const canvasTex = (size, rw, rh, draw) => {
                const c = document.createElement('canvas');
                c.width = c.height = size;
                draw(c.getContext('2d'), size, seed(size + 3));
                const t = new THREE.CanvasTexture(c);
                t.wrapS = t.wrapT = THREE.RepeatWrapping;
                t.repeat.set(rw, rh);
                t.anisotropy = 4;
                return t;
            };

            // Tábuas: faixas ao longo do comprimento, com veios, juntas escuras, pregos e desgaste
            const plankTex = canvasTex(256, 2, 12, (g, S, r) => {
                g.fillStyle = '#2a1c10';
                g.fillRect(0, 0, S, S);
                const n = 8, pw = S / n;
                for (let p = 0; p < n; p++) {
                    const v = Math.floor(r() * 22) - 11;
                    g.fillStyle = `rgb(${84 + v},${60 + v},${38 + v})`;
                    g.fillRect(p * pw + 2, 0, pw - 4, S);
                    for (let i = 0; i < 20; i++) {
                        g.strokeStyle = `rgba(28,16,8,${0.12 + r() * 0.2})`;
                        g.lineWidth = 0.7 + r();
                        const x0 = p * pw + 4 + r() * (pw - 8);
                        g.beginPath();
                        g.moveTo(x0, 0);
                        g.bezierCurveTo(x0 + (r() - 0.5) * 4, S * 0.3, x0 + (r() - 0.5) * 4, S * 0.7, x0 + (r() - 0.5) * 3, S);
                        g.stroke();
                    }
                    for (let k = 0; k < 3; k++) {
                        g.fillStyle = 'rgba(18,18,20,0.85)';
                        g.beginPath();
                        g.arc(p * pw + pw / 2, 30 + k * 100 + r() * 20, 1.6, 0, Math.PI * 2);
                        g.fill();
                    }
                    for (let k = 0; k < 3; k++) {
                        g.fillStyle = `rgba(18,12,6,${0.1 + r() * 0.15})`;
                        g.beginPath();
                        g.ellipse(p * pw + pw / 2, r() * S, 6 + r() * 8, 12 + r() * 20, 0, 0, Math.PI * 2);
                        g.fill();
                    }
                }
            });

            // Pedra irregular (pilares e cabeceiras): blocos de tamanhos variados, juntas, limo
            const stoneTex = canvasTex(256, 1, 1, (g, S, r) => {
                g.fillStyle = '#2a2824';
                g.fillRect(0, 0, S, S);
                let y = 0;
                while (y < S) {
                    const h = 28 + r() * 22;
                    let x = -r() * 50;
                    while (x < S) {
                        const w = 36 + r() * 58;
                        const v = Math.floor(r() * 20) - 10;
                        g.fillStyle = `rgb(${92 + v},${90 + v},${84 + v})`;
                        g.fillRect(x + 2, y + 2, w - 4, h - 4);
                        g.fillStyle = 'rgba(0,0,0,0.22)';
                        g.fillRect(x + 2, y + h - 7, w - 4, 5);
                        x += w;
                    }
                    y += h;
                }
                for (let i = 0; i < 40; i++) {
                    g.fillStyle = r() < 0.7 ? 'rgba(110,126,90,0.28)' : 'rgba(40,60,36,0.3)';
                    g.beginPath();
                    g.arc(r() * S, r() * S, 2 + r() * 6, 0, Math.PI * 2);
                    g.fill();
                }
            });

            // Água: manchas e ondulações suaves, tom turvo
            const waterTex = canvasTex(256, 6, 6, (g, S, r) => {
                g.fillStyle = '#1c2d35';
                g.fillRect(0, 0, S, S);
                for (let i = 0; i < 140; i++) {
                    const light = r() < 0.5;
                    g.fillStyle = light ? `rgba(120,160,170,${0.03 + r() * 0.06})` : `rgba(6,14,18,${0.05 + r() * 0.1})`;
                    g.beginPath();
                    g.ellipse(r() * S, r() * S, 6 + r() * 18, 1 + r() * 2.5, (r() - 0.5) * 0.4, 0, Math.PI * 2);
                    g.fill();
                }
            });

            // Água: anel que cobre o leito; a borda real aparece onde o terreno cruza o nível da água
            const waterGeo = new THREE.RingGeometry(LAKE.inner - 3.8, LAKE.outer + 4.2, 128);
            waterGeo.rotateX(-Math.PI / 2);
            const waterMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: waterTex,
                transparent: true,
                opacity: 0.82,
                roughness: 0.18,
                metalness: 0.15
            });
            this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
            this.waterMesh.position.y = LAKE.water;
            this.waterMesh.name = 'moat_water';
            keep(this.waterMesh);

            // Colisores nas duas margens: não se entra na água, só pela ponte
            const addShore = (R) => {
                const n = Math.ceil((2 * Math.PI * R) / 2.2);
                for (let i = 0; i < n; i++) {
                    const ang = (i / n) * Math.PI * 2;
                    const x = Math.sin(ang) * R, z = Math.cos(ang) * R;
                    if (Math.abs(x) < LAKE.bridgeHalfW + 1.8 && z < -20) continue; // vão da ponte
                    this.colliders.push({ x, z, radius: 1.3, type: 'lake_shore' });
                }
            };
            addShore(LAKE.inner - 0.5);
            addShore(LAKE.outer + 0.5);

            // Ponte
            const woodMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: plankTex, roughness: 0.92, metalness: 0 });
            const timberMat = new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.95, metalness: 0 });
            const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: stoneTex, roughness: 0.96, metalness: 0 });
            const zIn = LAKE.bridgeZIn, zOut = LAKE.bridgeZOut;
            const L = zIn - zOut;
            const yIn = LAKE.bridgeYIn;
            const yOut = this._landHeight(0, zOut);
            const midZ = (zIn + zOut) / 2;
            const midY = (yIn + yOut) / 2;
            const tilt = -Math.atan2(yIn - yOut, L);
            const deckY = (z) => yIn + (yOut - yIn) * ((zIn - z) / L);

            const deck = new THREE.Mesh(new THREE.BoxGeometry(LAKE.bridgeHalfW * 2, 0.3, L + 1.0), woodMat);
            deck.position.set(0, midY - 0.15, midZ);
            deck.rotation.x = tilt;
            deck.castShadow = true;
            deck.receiveShadow = true;
            keep(deck);

            // Vigas transversais embaixo do tabuleiro
            for (let z = zIn - 1.5; z > zOut + 1.5; z -= 2.6) {
                const beam = new THREE.Mesh(new THREE.BoxGeometry(LAKE.bridgeHalfW * 2 + 0.5, 0.26, 0.28), timberMat);
                beam.position.set(0, deckY(z) - 0.42, z);
                beam.castShadow = true;
                keep(beam);
            }

            // Corrimão: longarinas e postes
            for (const sx of [-1, 1]) {
                const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, L + 1.0), timberMat);
                rail.position.set(sx * (LAKE.bridgeHalfW - 0.07), midY + 0.72, midZ);
                rail.rotation.x = tilt;
                rail.castShadow = true;
                keep(rail);
                for (let z = zIn - 0.8; z > zOut + 0.8; z -= 2.8) {
                    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.8, 0.16), woodMat);
                    post.position.set(sx * (LAKE.bridgeHalfW - 0.07), deckY(z) + 0.4, z);
                    post.castShadow = true;
                    keep(post);
                }
            }

            // Pilares de pedra nas cabeceiras
            for (const z of [zIn + 0.6, zOut - 0.6]) {
                for (const sx of [-1, 1]) {
                    const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2, 0.9), stoneMat);
                    p.position.set(sx * (LAKE.bridgeHalfW + 0.2), deckY(z) + 0.9, z);
                    p.castShadow = true;
                    keep(p);
                }
            }

            // Pilares de pedra dentro da água sustentando o tabuleiro
            for (const z of [-42, -47, -52]) {
                const top = deckY(z) - 0.3;
                const bottom = LAKE.floor - 0.5;
                const h = top - bottom;
                for (const sx of [-1, 1]) {
                    const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, h, 8), stoneMat);
                    pier.position.set(sx * 1.2, bottom + h / 2, z);
                    pier.castShadow = true;
                    keep(pier);
                }
            }
        }

        async _buildCastle() {
            const group = new THREE.Group();
            group.name = 'castle_keep';

            const brickTex = this._createOldBrickTexture(256);
            const brickTexDark = this._createOldBrickTexture(256);
            brickTexDark.repeat.set(2.0, 1.3);
            const roofTex = this._createRoofSlateTexture(128);
            const woodTex = this._createWoodDoorTexture(128);

            const stone = new THREE.MeshStandardMaterial({
                map: brickTex, bumpMap: brickTex, bumpScale: 0.045,
                color: 0xb0a090, roughness: 0.92, metalness: 0.05
            });
            const stoneDark = new THREE.MeshStandardMaterial({
                map: brickTexDark, bumpMap: brickTexDark, bumpScale: 0.04,
                color: 0x8a7a6a, roughness: 0.9, metalness: 0.06
            });
            const stoneLight = new THREE.MeshStandardMaterial({
                map: brickTex, bumpMap: brickTex, bumpScale: 0.03,
                color: 0xc4b8a8, roughness: 0.88, metalness: 0.04
            });
            const roofMat = new THREE.MeshStandardMaterial({
                map: roofTex, bumpMap: roofTex, bumpScale: 0.03,
                color: 0x3f3f46, roughness: 0.9, metalness: 0.08
            });
            const woodDoor = new THREE.MeshStandardMaterial({
                map: woodTex, bumpMap: woodTex, bumpScale: 0.04,
                color: 0xa08060, roughness: 0.85, metalness: 0.04
            });
            const ironDoor = new THREE.MeshStandardMaterial({
                color: 0x52525b, roughness: 0.4, metalness: 0.75
            });
            const woodRot = new THREE.MeshStandardMaterial({
                color: 0x44403c, roughness: 0.95
            });
            const banner = new THREE.MeshStandardMaterial({
                color: 0x7f1d1d, roughness: 0.85, emissive: 0x450a0a, emissiveIntensity: 0.2,
                side: THREE.DoubleSide
            });

            const baseY = this.getTerrainHeight(0, 0);
            const keepZ = -6;
            const keepH = 16;
            const keepW = 18;
            const keepD = 16;

            // —— Keep principal (corpo + faixas + ameias) ——
            const keep = new THREE.Mesh(new THREE.BoxGeometry(keepW, keepH, keepD), stone);
            keep.position.set(0, baseY + keepH * 0.5, keepZ);
            keep.castShadow = true;
            keep.receiveShadow = true;
            group.add(keep);
            this.colliders.push({ x: 0, z: keepZ, halfW: 9.2, halfD: 8.2, type: 'keep' });

            // Faixas horizontais de pedra (detalhe)
            for (const fy of [0.22, 0.48, 0.75]) {
                const band = new THREE.Mesh(
                    new THREE.BoxGeometry(keepW + 0.4, 0.45, keepD + 0.4),
                    stoneLight
                );
                band.position.set(0, baseY + keepH * fy, keepZ);
                group.add(band);
            }

            // Ameias no topo do keep
            const battY = baseY + keepH + 0.55;
            for (let i = -3; i <= 3; i++) {
                if (i === 0) continue;
                for (const side of [
                    { x: i * 2.4, z: keepZ - keepD * 0.5 - 0.15 },
                    { x: i * 2.4, z: keepZ + keepD * 0.5 + 0.15 }
                ]) {
                    const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 0.7), stoneDark);
                    m.position.set(side.x, battY, side.z);
                    m.castShadow = true;
                    group.add(m);
                }
            }
            for (let i = -3; i <= 3; i++) {
                for (const side of [
                    { x: -keepW * 0.5 - 0.15, z: keepZ + i * 1.9 },
                    { x:  keepW * 0.5 + 0.15, z: keepZ + i * 1.9 }
                ]) {
                    const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.3, 1.4), stoneDark);
                    m.position.set(side.x, battY, side.z);
                    m.castShadow = true;
                    group.add(m);
                }
            }

            // Janelas — frente = face SUL (de frente para o portão)
            const winMat = new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 1 });
            const frontZ = keepZ - keepD * 0.5; // sul
            const backZ = keepZ + keepD * 0.5;  // norte
            for (const wx of [-5, 5]) {
                for (const wy of [5, 11]) {
                    // frente (sul)
                    const w1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.0, 0.25), winMat);
                    w1.position.set(wx, baseY + wy, frontZ - 0.05);
                    group.add(w1);
                    const f1 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.3, 0.15), stoneLight);
                    f1.position.set(wx, baseY + wy, frontZ - 0.02);
                    group.add(f1);
                    // trás (norte)
                    const w2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.0, 0.25), winMat);
                    w2.position.set(wx, baseY + wy, backZ + 0.05);
                    group.add(w2);
                }
            }
            for (const wz of [-3, 3]) {
                for (const wy of [5, 11]) {
                    for (const sx of [-1, 1]) {
                        const w = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.8, 1.2), winMat);
                        w.position.set(sx * (keepW * 0.5 + 0.05), baseY + wy, keepZ + wz);
                        group.add(w);
                    }
                }
            }

            // —— Torre central ——
            const keepTower = new THREE.Mesh(
                new THREE.CylinderGeometry(4.2, 5.0, 13, 12),
                stoneDark
            );
            keepTower.position.set(0, baseY + keepH + 6.5, keepZ);
            keepTower.castShadow = true;
            group.add(keepTower);
            // anéis da torre
            for (const ry of [3, 8]) {
                const ring = new THREE.Mesh(
                    new THREE.CylinderGeometry(5.1, 5.1, 0.4, 12),
                    stoneLight
                );
                ring.position.set(0, baseY + keepH + ry, keepZ);
                group.add(ring);
            }
            // ameias da torre
            for (let i = 0; i < 10; i++) {
                const a = (i / 10) * Math.PI * 2;
                if (i % 2 === 0) continue;
                const bm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 0.55), stone);
                bm.position.set(
                    Math.cos(a) * 4.5,
                    baseY + keepH + 13.5,
                    keepZ + Math.sin(a) * 4.5
                );
                bm.lookAt(0, baseY + keepH + 13.5, keepZ);
                group.add(bm);
            }
            const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 5.5, 10), roofMat);
            keepRoof.position.set(0, baseY + keepH + 16.5, keepZ);
            keepRoof.castShadow = true;
            group.add(keepRoof);
            // ponteira
            const spire = new THREE.Mesh(
                new THREE.CylinderGeometry(0.08, 0.12, 2.2, 6),
                ironDoor
            );
            spire.position.set(0, baseY + keepH + 20, keepZ);
            group.add(spire);

            // —— Torres de canto do pátio ——
            const cornerTowers = [
                { x: -16, z: 14 },
                { x: 16, z: 14 },
                { x: -16, z: -18 },
                { x: 16, z: -18 }
            ];
            for (const t of cornerTowers) {
                const ty = this.getTerrainHeight(t.x, t.z);
                const body = new THREE.Mesh(
                    new THREE.CylinderGeometry(2.9, 3.4, 15, 10),
                    stoneDark
                );
                body.position.set(t.x, ty + 7.5, t.z);
                body.castShadow = true;
                body.receiveShadow = true;
                group.add(body);
                // base
                const base = new THREE.Mesh(
                    new THREE.CylinderGeometry(3.8, 4.0, 1.2, 10),
                    stone
                );
                base.position.set(t.x, ty + 0.6, t.z);
                group.add(base);
                // janelas
                for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
                    const ww = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.2), winMat);
                    ww.position.set(
                        t.x + Math.cos(a) * 3.15,
                        ty + 8,
                        t.z + Math.sin(a) * 3.15
                    );
                    ww.lookAt(t.x, ty + 8, t.z);
                    group.add(ww);
                }
                // ameias
                for (let i = 0; i < 8; i++) {
                    const a = (i / 8) * Math.PI * 2;
                    if (i % 2 === 0) continue;
                    const bm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.45), stone);
                    bm.position.set(
                        t.x + Math.cos(a) * 3.1,
                        ty + 15.4,
                        t.z + Math.sin(a) * 3.1
                    );
                    group.add(bm);
                }
                const roof = new THREE.Mesh(new THREE.ConeGeometry(4.0, 4.0, 8), roofMat);
                roof.position.set(t.x, ty + 17.5, t.z);
                roof.castShadow = true;
                group.add(roof);

                this.colliders.push({ x: t.x, z: t.z, radius: 3.6, type: 'tower' });
            }

            // Muros internos do pátio — contínuos, altura uniforme, sem buracos
            // Retângulo em volta do keep; abertura só no sul (arco de entrada)
            const wallH = 6.5;
            const wallT = 2.0;
            // Altura de base única (evita muro irregular no terreno)
            const wallBaseY = this.getTerrainHeight(0, 0);
            const innerDefs = [
                // Norte
                { x: 0, z: 14, w: 34, d: wallT },
                // Oeste
                { x: -16, z: -2, w: wallT, d: 34 },
                // Leste
                { x: 16, z: -2, w: wallT, d: 34 },
                // Sul — dois trechos com vão central para o arco
                { x: -10.5, z: -20, w: 11, d: wallT },
                { x:  10.5, z: -20, w: 11, d: wallT }
            ];
            for (const w of innerDefs) {
                const mesh = new THREE.Mesh(
                    new THREE.BoxGeometry(w.w, wallH, w.d),
                    stone
                );
                mesh.position.set(w.x, wallBaseY + wallH * 0.5, w.z);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                group.add(mesh);

                // Cap uniforme no topo
                const cap = new THREE.Mesh(
                    new THREE.BoxGeometry(w.w + 0.15, 0.35, w.d + 0.15),
                    stoneLight
                );
                cap.position.set(w.x, wallBaseY + wallH + 0.15, w.z);
                group.add(cap);

                // Ameias regulares
                const alongX = w.w >= w.d;
                const len = alongX ? w.w : w.d;
                const nMer = Math.max(2, Math.floor(len / 2.4));
                for (let i = 0; i < nMer; i++) {
                    const t = nMer === 1 ? 0 : (i / (nMer - 1) - 0.5);
                    const mer = new THREE.Mesh(
                        new THREE.BoxGeometry(
                            alongX ? 1.15 : w.w * 0.95,
                            1.05,
                            alongX ? w.d * 0.95 : 1.15
                        ),
                        stoneDark
                    );
                    mer.position.set(
                        alongX ? w.x + t * (len - 1.4) : w.x,
                        wallBaseY + wallH + 0.7,
                        alongX ? w.z : w.z + t * (len - 1.4)
                    );
                    group.add(mer);
                }

                this.colliders.push({
                    x: w.x, z: w.z,
                    halfW: w.w * 0.5 + 0.25,
                    halfD: w.d * 0.5 + 0.25,
                    type: 'inner_wall'
                });
            }

            // Portão interno (arco) — SUL, no vão do muro (altura alinhada)
            const archZ = -20;
            const archL = new THREE.Mesh(new THREE.BoxGeometry(2.4, wallH + 1.2, 2.4), stoneDark);
            archL.position.set(-4.0, wallBaseY + (wallH + 1.2) * 0.5, archZ);
            archL.castShadow = true;
            group.add(archL);
            const archR = new THREE.Mesh(new THREE.BoxGeometry(2.4, wallH + 1.2, 2.4), stoneDark);
            archR.position.set(4.0, wallBaseY + (wallH + 1.2) * 0.5, archZ);
            archR.castShadow = true;
            group.add(archR);
            const archTop = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.8, 2.6), stone);
            archTop.position.set(0, wallBaseY + wallH + 0.9, archZ);
            archTop.castShadow = true;
            group.add(archTop);
            const archInner = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.7, 2.2), stoneLight);
            archInner.position.set(0, wallBaseY + wallH + 0.2, archZ);
            group.add(archInner);

            // Bandeiras na FRENTE (sul) do keep
            for (const bx of [-5.5, 5.5]) {
                const pole = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.08, 0.1, 10, 6),
                    woodRot
                );
                pole.position.set(bx, baseY + 13, keepZ - keepD * 0.5 - 0.3);
                group.add(pole);
                const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), banner);
                flag.position.set(bx + Math.sign(bx) * 1.2, baseY + 16.5, keepZ - keepD * 0.5 - 0.3);
                flag.rotation.y = Math.PI / 2;
                group.add(flag);
            }

            // —— Porta do keep na face SUL (de frente para o portão) ——
            const doorZ = keepZ - keepD * 0.5 - 0.2; // logo na face sul
            const doorY = baseY + 2.2;

            // Moldura de pedra
            const frame = new THREE.Mesh(new THREE.BoxGeometry(5.4, 6.0, 0.55), stoneDark);
            frame.position.set(0, doorY + 0.5, doorZ);
            frame.castShadow = true;
            group.add(frame);
            const doorLintel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.55, 0.7), stoneLight);
            doorLintel.position.set(0, doorY + 3.5, doorZ - 0.05);
            group.add(doorLintel);

            const recess = new THREE.Mesh(
                new THREE.BoxGeometry(3.9, 4.7, 0.35),
                new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 1 })
            );
            recess.position.set(0, doorY + 0.2, doorZ - 0.15);
            group.add(recess);

            for (const side of [-1, 1]) {
                const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.75, 4.3, 0.24), woodDoor);
                leaf.position.set(side * 0.95, doorY + 0.15, doorZ - 0.35);
                leaf.castShadow = true;
                group.add(leaf);
                for (const yy of [-1.3, 0, 1.3]) {
                    const band = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.28), ironDoor);
                    band.position.set(side * 0.95, doorY + 0.15 + yy, doorZ - 0.42);
                    group.add(band);
                }
                const knob = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), ironDoor);
                knob.position.set(side * 0.35, doorY + 0.15, doorZ - 0.55);
                group.add(knob);
            }

            // Tochas ao lado da porta (face sul)
            for (const side of [-1, 1]) {
                const bracket = new THREE.Mesh(
                    new THREE.BoxGeometry(0.15, 0.15, 0.35),
                    ironDoor
                );
                bracket.position.set(side * 3.2, doorY + 1.8, doorZ - 0.4);
                group.add(bracket);
                const torch = new THREE.Mesh(
                    new THREE.SphereGeometry(0.24, 8, 6),
                    new THREE.MeshStandardMaterial({
                        color: 0xffaa33,
                        emissive: 0xff6600,
                        emissiveIntensity: 1.1
                    })
                );
                torch.position.set(side * 3.2, doorY + 2.15, doorZ - 0.55);
                group.add(torch);
                // sem PointLight (custo alto) — só emissive
            }

            // Buttresses / contrafortes nas laterais do keep
            for (const sx of [-1, 1]) {
                for (const sz of [-1, 1]) {
                    const butt = new THREE.Mesh(
                        new THREE.BoxGeometry(2.2, keepH * 0.85, 2.2),
                        stoneDark
                    );
                    butt.position.set(
                        sx * (keepW * 0.5 - 0.2),
                        baseY + keepH * 0.42,
                        keepZ + sz * (keepD * 0.5 - 0.2)
                    );
                    butt.castShadow = true;
                    group.add(butt);
                }
            }

            this.scene.add(group);
            this._groups.push(group);
        }

        /** Detalhes do pátio: ossos, túmulos, pedras quebradas, fogueiras apagadas */
        async _buildCourtyardDetails() {
            const group = new THREE.Group();
            group.name = 'courtyard_details';
            const boneMat = new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.85 });
            const stoneMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.92 });
            const ashMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 1 });

            // Túmulos
            const graves = [
                { x: -8, z: 6 }, { x: -2, z: 5.5 },
                { x: 6, z: 8 }, { x: 4, z: 9 }
            ];
            for (const g of graves) {
                const y = this.getTerrainHeight(g.x, g.z);
                const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 0.7), stoneMat);
                slab.position.set(g.x, y + 0.1, g.z);
                slab.rotation.y = (Math.random() - 0.5) * 0.4;
                group.add(slab);
                const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, 0.15), stoneMat);
                head.position.set(g.x, y + 0.55, g.z - 0.35);
                head.rotation.y = slab.rotation.y;
                group.add(head);
            }

            // Ossos espalhados (poucos)
            for (let i = 0; i < 6; i++) {
                const x = (Math.random() - 0.5) * 28;
                const z = (Math.random() - 0.5) * 24;
                const y = this.getTerrainHeight(x, z);
                const bone = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.04, 0.05, 0.45 + Math.random() * 0.3, 5),
                    boneMat
                );
                bone.position.set(x, y + 0.08, z);
                bone.rotation.set(Math.random(), Math.random() * Math.PI, Math.random());
                group.add(bone);
            }

            // Fogueiras apagadas
            for (const p of [{ x: 2, z: 1 }, { x: -10, z: -4 }]) {
                const y = this.getTerrainHeight(p.x, p.z);
                const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, 0.12, 8), ashMat);
                ash.position.set(p.x, y + 0.06, p.z);
                group.add(ash);
                for (let i = 0; i < 4; i++) {
                    const log = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.08, 0.1, 0.7, 5),
                        new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.95 })
                    );
                    const a = (i / 4) * Math.PI * 2;
                    log.position.set(p.x + Math.cos(a) * 0.25, y + 0.15, p.z + Math.sin(a) * 0.25);
                    log.rotation.z = Math.PI / 2;
                    log.rotation.y = a;
                    group.add(log);
                }
            }

            // Pilares caídos
            for (const p of [{ x: 11, z: -8, rot: 0.9 }, { x: -12, z: 3, rot: -0.6 }]) {
                const y = this.getTerrainHeight(p.x, p.z);
                const col = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.55, 0.65, 5.5, 8),
                    stoneMat
                );
                col.position.set(p.x, y + 0.9, p.z);
                col.rotation.z = p.rot;
                col.castShadow = true;
                group.add(col);
            }

            this.scene.add(group);
            this._groups.push(group);
        }

        /** Árvores mortas ao redor do castelo */
        async _buildDeadTrees() {
            const trunkMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.95 });
            const count = this.cfg.treeCount || 12;
            for (let i = 0; i < count; i++) {
                const ang = Math.random() * Math.PI * 2;
                const r = 28 + Math.random() * 45;
                const x = Math.cos(ang) * r;
                const z = Math.sin(ang) * r;
                // evita centro do pátio e o lago/ponte
                if (Math.hypot(x, z) < 22) continue;
                if (this._inLake(x, z)) continue;
                const y = this.getTerrainHeight(x, z);
                const h = 4 + Math.random() * 5;
                const trunk = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.15, 0.35, h, 5),
                    trunkMat
                );
                // Enterra a base e inclina pouco (evita árvore flutuando)
                trunk.position.set(x, y + h * 0.5 - 0.25, z);
                trunk.rotation.z = (Math.random() - 0.5) * 0.12;
                // sem sombra / galhos — ganho de FPS
                this.scene.add(trunk);
                this._instanced.push(trunk);
                this.colliders.push({ x, z, radius: 0.6, type: 'tree' });
            }
        }

        /** Rochas espalhadas */
        async _buildRocks() {
            const rockMat = new THREE.MeshStandardMaterial({ color: 0x44403c, roughness: 0.95 });
            const rockN = this.cfg.rockCount || 14;
            for (let i = 0; i < rockN; i++) {
                const ang = Math.random() * Math.PI * 2;
                const r = 15 + Math.random() * 55;
                const x = Math.cos(ang) * r;
                const z = Math.sin(ang) * r;
                if (this._inLake(x, z)) continue;
                const y = this.getTerrainHeight(x, z);
                const s = 0.4 + Math.random() * 1.2;
                const rock = new THREE.Mesh(
                    new THREE.DodecahedronGeometry(s, 0),
                    rockMat
                );
                rock.position.set(x, y + s * 0.35, z);
                rock.rotation.set(Math.random(), Math.random(), Math.random());
                rock.castShadow = true;
                rock.receiveShadow = true;
                this.scene.add(rock);
                this._instanced.push(rock);
                if (s > 0.8) {
                    this.colliders.push({ x, z, radius: s * 0.9, type: 'rock' });
                }
            }
        }


        /** Baú de tesouro estilo madeira antiga (tampa animável) */
        _createTreasureChest(scale = 1) {
            const s = scale;
            const group = new THREE.Group();
            group.name = 'treasure_chest';

            const wood = new THREE.MeshStandardMaterial({
                color: 0x7a4a1f, roughness: 0.88, metalness: 0.04
            });
            const woodDark = new THREE.MeshStandardMaterial({
                color: 0x4e2e12, roughness: 0.9, metalness: 0.04
            });
            const woodDeep = new THREE.MeshStandardMaterial({
                color: 0x2c1808, roughness: 0.92, metalness: 0.02
            });
            const gold = new THREE.MeshStandardMaterial({
                color: 0xc9a03a, roughness: 0.38, metalness: 0.78,
                emissive: 0x5a4010, emissiveIntensity: 0.15
            });
            const goldDark = new THREE.MeshStandardMaterial({
                color: 0x8a6a1c, roughness: 0.45, metalness: 0.7
            });

            // Corpo principal
            const body = new THREE.Mesh(new THREE.BoxGeometry(1.7 * s, 0.9 * s, 1.1 * s), wood);
            body.position.y = 0.52 * s;
            body.castShadow = true;
            body.receiveShadow = true;
            group.add(body);

            // Interior escuro
            const inner = new THREE.Mesh(
                new THREE.BoxGeometry(1.5 * s, 0.12 * s, 0.9 * s),
                woodDeep
            );
            inner.position.y = 0.2 * s;
            group.add(inner);

            // Faixas douradas horizontais (cima e baixo)
            for (const yy of [0.22, 0.78]) {
                const band = new THREE.Mesh(
                    new THREE.BoxGeometry(1.78 * s, 0.1 * s, 1.18 * s),
                    gold
                );
                band.position.y = yy * s;
                band.castShadow = true;
                group.add(band);
            }
            // Correias laterais verticais
            for (const sx of [-0.72, 0.72]) {
                const strap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.12 * s, 0.9 * s, 1.16 * s),
                    goldDark
                );
                strap.position.set(sx * s, 0.52 * s, 0);
                group.add(strap);
            }

            // Rebites nos cantos da frente
            const rivetGeo = new THREE.SphereGeometry(0.05 * s, 6, 6);
            for (const [rx, ry] of [[-0.75, 0.85], [0.75, 0.85], [-0.75, 0.22], [0.75, 0.22]]) {
                const rivet = new THREE.Mesh(rivetGeo, gold);
                rivet.position.set(rx * s, ry * s, 0.56 * s);
                group.add(rivet);
            }

            // Fechadura
            const lock = new THREE.Mesh(
                new THREE.BoxGeometry(0.26 * s, 0.3 * s, 0.1 * s),
                gold
            );
            lock.position.set(0, 0.72 * s, 0.58 * s);
            lock.castShadow = true;
            group.add(lock);
            const keyhole = new THREE.Mesh(
                new THREE.CylinderGeometry(0.035 * s, 0.035 * s, 0.06 * s, 8),
                woodDeep
            );
            keyhole.rotation.x = Math.PI / 2;
            keyhole.position.set(0, 0.68 * s, 0.64 * s);
            group.add(keyhole);

            // Tampa com pivô na borda traseira
            ChestInterior.add(group, { w: 1.7 * s, d: 1.1 * s, topY: 0.97 * s, s: s });
            const lidPivot = new THREE.Group();
            lidPivot.position.set(0, 0.97 * s, -0.55 * s);
            group.add(lidPivot);

            const lid = new THREE.Mesh(
                new THREE.BoxGeometry(1.72 * s, 0.2 * s, 1.12 * s),
                wood
            );
            lid.position.set(0, 0.04 * s, 0.55 * s);
            lid.castShadow = true;
            lidPivot.add(lid);

            // Topo da tampa (leve curva visual)
            const lidTop = new THREE.Mesh(
                new THREE.BoxGeometry(1.68 * s, 0.12 * s, 1.05 * s),
                woodDark
            );
            lidTop.position.set(0, 0.16 * s, 0.55 * s);
            lidTop.castShadow = true;
            lidPivot.add(lidTop);

            // Faixa da tampa
            const lidBand = new THREE.Mesh(
                new THREE.BoxGeometry(1.76 * s, 0.08 * s, 1.16 * s),
                gold
            );
            lidBand.position.set(0, 0.08 * s, 0.55 * s);
            lidPivot.add(lidBand);

            group.userData = {
                type: 'chest',
                opened: false,
                lidPivot,
                goldMat: gold,
                baseY: 0
            };
            return group;
        }


        _initCollectibles() {
            // Cristais sombrios
            const crystalMat = new THREE.MeshStandardMaterial({
                color: 0x6366f1,
                emissive: 0x4338ca,
                emissiveIntensity: 0.55,
                roughness: 0.25,
                metalness: 0.3,
                transparent: true,
                opacity: 0.9
            });

            const crystalPos = [
                { x: -20, z: -10 }, { x: 18, z: -16 },
                { x: 0, z: -22 }
            ];
            for (const p of crystalPos) {
                const y = this.getTerrainHeight(p.x, p.z);
                const mesh = new THREE.Mesh(
                    new THREE.OctahedronGeometry(0.45, 0),
                    crystalMat.clone()
                );
                mesh.position.set(p.x, y + 0.6, p.z);
                mesh.userData.type = 'collectible';
                mesh.userData.kind = 'crystal';
                mesh.userData.value = 15;
                this.scene.add(mesh);
                this.collectibles.push(mesh);
                this._instanced.push(mesh);
            }

            // Baús do castelo
            const chestPositions = [
                { x: 0, z: -10, id: 'castle_chest_keep' },
                { x: -14, z: 10, id: 'castle_chest_yard' },
                { x: 15, z: -15, id: 'castle_chest_tower' }
            ];
            for (const pos of chestPositions) {
                const cy = this.getTerrainHeight(pos.x, pos.z);
                const chest = this._createTreasureChest(1.05);
                chest.position.set(pos.x, cy, pos.z);
                chest.rotation.y = Math.random() * Math.PI * 2;
                chest.name = pos.id;
                chest.userData.id = pos.id;
                chest.userData.type = 'chest';
                chest.userData.opened = false;
                chest.userData.baseY = cy;
                this.scene.add(chest);
                this.chests.push(chest);
                this._groups.push(chest);
                this.colliders.push({ x: pos.x, z: pos.z, radius: 1.4, type: 'chest' });
            }
        }

        _setupAtmosphere() {
            // Neblina densa e escura
            this.scene.fog = new THREE.FogExp2(0x0f172a, 0.014);
            this.scene.background = new THREE.Color(0x0b1220);

            // Partículas de névoa flutuante
            const fogMat = new THREE.MeshBasicMaterial({
                color: 0x64748b,
                transparent: true,
                opacity: 0.12,
                depthWrite: false
            });
            for (let i = 0; i < 6; i++) {
                const a = Math.random() * Math.PI * 2;
                const r = 10 + Math.random() * 50;
                const mesh = new THREE.Mesh(
                    new THREE.SphereGeometry(2 + Math.random() * 3, 8, 6),
                    fogMat.clone()
                );
                mesh.position.set(
                    Math.cos(a) * r,
                    2 + Math.random() * 4,
                    Math.sin(a) * r
                );
                this.scene.add(mesh);
                this._fogParticles.push({
                    mesh,
                    phase: Math.random() * Math.PI * 2,
                    baseY: mesh.position.y,
                    speed: 0.15 + Math.random() * 0.2
                });
                this._groups.push(mesh);
            }
        }

        /** Ponto de interação da porta do keep (mapa3 → interior). */
        getCastleDoorPoint() {
            // Porta na face sul do keep (z ≈ -14.2), de frente para o portão
            const doorZ = -6 - 8 - 0.2;
            const baseY = this.getTerrainHeight ? this.getTerrainHeight(0, doorZ - 2) : 0;
            return {
                x: 0,
                z: doorZ - 1.5,
                y: baseY,
                radius: 3.5,
                label: 'Entrar no Keep [E]',
                type: 'castle_door'
            };
        }

        /** Spawns densos de esqueletos para o Castelo Abandonado */
        getCastleSpawns() {
            // Menos inimigos = melhor FPS no mapa 3
            return [
                { x: 5, z: 4, type: 'skeleton' },
                { x: -6, z: 5, type: 'skeleton' },
                { x: 3, z: -3, type: 'skeleton' },
                { x: -4, z: -8, type: 'skeleton' },
                { x: 8, z: -10, type: 'skeleton' },
                { x: -10, z: 8, type: 'skeleton' },
                { x: 12, z: -14, type: 'skeleton' },
                { x: -12, z: -12, type: 'skeleton' },
                { x: 0, z: -16, type: 'skeleton' },
                { x: 0, z: -6, type: 'shadow' }
            ];
        }

        update(time) {
            // Atualiza animações a cada 2 frames (menos custo)
            this._updSkip = (this._updSkip || 0) + 1;
            if (this._updSkip % 2 !== 0) return;

            for (let i = 0; i < this._embers.length; i++) {
                const m = this._embers[i];
                if (m.material && m.material.emissiveIntensity != null) {
                    m.material.emissiveIntensity = 0.4 + Math.sin(time * 4 + i) * 0.3;
                }
            }
            for (const f of this._fogParticles) {
                f.mesh.position.y = f.baseY + Math.sin(time * f.speed + f.phase) * 0.8;
            }
            for (let i = 0; i < this.chests.length; i++) {
                const ch = this.chests[i];
                if (ch.userData && ch.userData.baseY != null && !ch.userData.opened) {
                    ch.position.y = ch.userData.baseY + Math.sin(time * 2 + i) * 0.06;
                }
            }
            for (const c of this.collectibles) {
                if (!c || !c.position) continue;
                c.rotation.y += 0.03;
            }
        }

        /** Limites do mapa */
        clampPosition(pos) {
            const b = this.cfg.bound;
            pos.x = Math.max(-b, Math.min(b, pos.x));
            pos.z = Math.max(-b, Math.min(b, pos.z));
            return pos;
        }

        dispose() {
            const disposeMesh = (obj) => {
                if (!obj) return;
                if (obj.geometry) obj.geometry.dispose();
                if (obj.material) {
                    if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
                    else obj.material.dispose();
                }
            };

            if (this.terrainMesh) {
                this.scene.remove(this.terrainMesh);
                disposeMesh(this.terrainMesh);
                this.terrainMesh = null;
            }
            if (this.waterMesh) {
                this.scene.remove(this.waterMesh);
                disposeMesh(this.waterMesh);
                this.waterMesh = null;
            }
            for (const m of this._lakeMeshes || []) {
                this.scene.remove(m);
                disposeMesh(m);
            }
            this._lakeMeshes = [];
            for (const inst of this._instanced) {
                this.scene.remove(inst);
                disposeMesh(inst);
            }
            this._instanced.length = 0;
            for (const g of this._groups) {
                this.scene.remove(g);
                if (g.traverse) g.traverse(disposeMesh);
                else disposeMesh(g);
            }
            this._groups.length = 0;
            for (const c of this.collectibles) {
                this.scene.remove(c);
                disposeMesh(c);
            }
            this.collectibles.length = 0;
            this.chests.length = 0;
            this.colliders.length = 0;
            this._embers = [];
            this._fogParticles = [];
            this._built = false;
        }
    }

    global.WorldMap3 = WorldMap3;

})(typeof window !== 'undefined' ? window : globalThis);
