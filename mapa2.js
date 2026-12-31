/**
 * mapa2_melhorado.js — Segunda área: Vale Selvagem (fora da muralha)
 * Versão melhorada com texturas realistas, água animada e efeitos visuais
 *
 * Melhorias:
 * - Texturas procedurais com normal maps
 * - Água animada com shader
 * - Variação de terreno com múltiplos biomas
 * - Vegetação mais detalhada
 * - Iluminação aprimorada
 * - Efeitos de fog e partículas
 *
 * Depende de: THREE (global)
 * API:
 *   const world2 = new WorldMap2(scene, options);
 *   await world2.build(onProgress);
 *   world2.getTerrainHeight(x, z);
 *   world2.update(time);
 *   world2.dispose();
 */
(function (global) {
    'use strict';

    const DEFAULTS = {
        mapSize: 280,
        segments: 48,        // terreno leve (era 128)
        waterLevel: 0.35,
        treeCount: 55,       // menos árvores (era 200)
        bushCount: 0,
        herbCount: 0,
        flowerCount: 0,
        bound: 125,
        /** Muralha do Vale Selvagem */
        wallRadius: 110,
        wallHeight: 12,
        wallThickness: 3.6,
        wallSegments: 48,    // muralha leve (era 88)
        gateWidth: 14,
        gateAngle: Math.PI / 2, // leste — terreno seco (mesmo estilo da vila)
        /** Configurações visuais */
        enableFog: true,
        enableNoise: true,
        terrainScale: 1.2,
        /** Esconderijo dos Ladrões (centro da construção, no sudoeste do vale) */
        hideout: { x: -52, z: -74 }
    };

    const _dummy = new THREE.Object3D();

    // =====================================================================
    // SHADER PROCEDURAL DA ÁGUA
    // =====================================================================
    const waterVertexShader = `
        uniform float time;
        uniform float waveScale;
        uniform float waveSpeed;
        
        varying vec3 vPosition;
        varying vec3 vNormal;
        varying float vWave;
        
        void main() {
            vec3 pos = position;
            
            // Ondas senoidais
            float wave1 = sin(pos.x * 0.05 + time * waveSpeed) * 0.15;
            float wave2 = sin(pos.z * 0.04 - time * waveSpeed * 0.7) * 0.12;
            float wave3 = sin((pos.x + pos.z) * 0.03 + time * waveSpeed * 0.5) * 0.08;
            
            pos.y += wave1 + wave2 + wave3;
            
            vPosition = pos;
            vWave = wave1 + wave2 + wave3;
            vNormal = normalize(normalMatrix * normal);
            
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
    `;

    const waterFragmentShader = `
        uniform float time;
        uniform vec3 waterColor1;
        uniform vec3 waterColor2;
        
        varying vec3 vPosition;
        varying vec3 vNormal;
        varying float vWave;
        
        void main() {
            // Reflexo baseado na altura da onda
            vec3 foam = vec3(1.0) * smoothstep(0.1, 0.25, vWave);
            
            // Animação de cor
            vec3 color = mix(waterColor1, waterColor2, 0.5 + 0.3 * sin(time * 0.5));
            color += foam * 0.3;
            
            // Especular simples
            vec3 viewDir = normalize(-vPosition);
            float spec = pow(max(dot(vNormal, viewDir), 0.0), 32.0) * 0.5;
            
            gl_FragColor = vec4(color + vec3(spec), 0.75);
        }
    `;

    // =====================================================================
    // GERADOR DE RUÍDO PERLIN SIMPLIFICADO
    // =====================================================================
    class SimplexNoise {
        constructor() {
            this.p = [];
            for (let i = 0; i < 256; i++) {
                this.p[i] = Math.floor(Math.random() * 256);
            }
            this.p = this.p.concat(this.p);
        }

        fade(t) {
            return t * t * t * (t * (t * 6 - 15) + 10);
        }

        lerp(a, b, t) {
            return a + (b - a) * t;
        }

        grad(hash, x, y) {
            const h = hash & 15;
            const u = h < 8 ? x : y;
            const v = h < 8 ? y : x;
            return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
        }

        perlin(x, y) {
            const X = Math.floor(x) & 255;
            const Y = Math.floor(y) & 255;

            const xf = x - Math.floor(x);
            const yf = y - Math.floor(y);

            const u = this.fade(xf);
            const v = this.fade(yf);

            const n00 = this.grad(this.p[this.p[X] + Y], xf, yf);
            const n10 = this.grad(this.p[this.p[X + 1] + Y], xf - 1, yf);
            const n01 = this.grad(this.p[this.p[X] + Y + 1], xf, yf - 1);
            const n11 = this.grad(this.p[this.p[X + 1] + Y + 1], xf - 1, yf - 1);

            const nx0 = this.lerp(n00, n10, u);
            const nx1 = this.lerp(n01, n11, u);
            return this.lerp(nx0, nx1, v);
        }
    }

    class WorldMap2 {
        /**
         * @param {THREE.Scene} scene
         * @param {object} [options]
         */
        constructor(scene, options = {}) {
            if (!scene) throw new Error('[WorldMap2] scene é obrigatória');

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
            this._built = false;
            this._noiseGen = new SimplexNoise();
        }

        // =====================================================================
        // ALTURA DO TERRENO — melhorada com Perlin Noise
        // =====================================================================
        getTerrainHeight(x, z, y) {
            // Piso do covil: dentro da construção a altura é a do piso; ao redor, transição suave
            // Zonas planas (covil e calabouço): altura fixa dentro, transição suave ao redor (se ring > 0)
            const zones = this._flatZones;
            if (zones) {
                for (const hf of zones) {
                    // Zona restrita a uma faixa de altura (calabouço): só vale para quem está nela
                    if (hf.yMin != null && (y == null || y < hf.yMin || y > hf.yMax)) continue;
                    const d = Math.max(Math.abs(x - hf.x) - hf.hw, Math.abs(z - hf.z) - hf.hd);
                    if (d <= 0) return hf.y;
                    if (hf.ring > 0 && d < hf.ring) {
                        const t = d / hf.ring;
                        return hf.y * (1 - t) + this._baseTerrainHeight(x, z) * t;
                    }
                }
            }
            return this._baseTerrainHeight(x, z);
        }

        _baseTerrainHeight(x, z) {
            const dist = Math.hypot(x, z);

            // Clareira central plana
            if (dist < 12) return 1.4;

            // Plató plano sob a carruagem (evita solo irregular)
            const cartDx = x - 10;
            const cartDz = z + 8;
            const cartDist = Math.hypot(cartDx, cartDz);
            if (cartDist < 7.5) return 1.45;
            if (cartDist < 10) {
                // transição suave para o terreno natural
                const t = (cartDist - 7.5) / 2.5;
                const natural = this._rawTerrainHeight(x, z);
                return 1.45 * (1 - t) + natural * t;
            }

            return this._rawTerrainHeight(x, z);
        }

        /** Altura natural do vale (sem platôs). */
        _rawTerrainHeight(x, z) {
            const dist = Math.hypot(x, z);
            const noise1 = this._noiseGen.perlin(x * 0.015, z * 0.015) * 4.5;
            const noise2 = this._noiseGen.perlin(x * 0.03, z * 0.03) * 2.2;
            const noise3 = this._noiseGen.perlin(x * 0.06, z * 0.06) * 1.1;

            // Um único riacho diagonal (vale central)
            const stream = Math.abs(x * 0.7 + z * 0.7 - 8);
            const streamF = stream < 6 ? Math.pow(stream / 6, 1.8) : 1;

            let h = noise1 + noise2 + noise3;
            // menos ondulação → menos “rios” falsos por depressões
            h += Math.sin(x * 0.018) * 0.7 + Math.cos(z * 0.016) * 0.55;

            if (dist > 90) {
                h += (dist - 90) * 0.12;
            }

            // Fora do riacho, eleva o piso mínimo para não formar poças
            let height = h * streamF * this.cfg.terrainScale + 1.35;
            if (stream >= 6) height = Math.max(height, this.cfg.waterLevel + 0.65);
            return Math.max(-0.4, height);
        }

        // =====================================================================
        // BUILD
        // =====================================================================
        async build(onProgress) {
            const progress = async (pct, msg) => {
                if (typeof onProgress === 'function') await onProgress(pct, msg);
            };

            await progress(5, 'Gerando Vale Selvagem...');
            await this._buildTerrain();

            await progress(20, 'Erguendo muralha do vale...');
            await this._buildPerimeterWalls();

            await progress(35, 'Erguendo ruínas antigas...');
            await this._buildRuins();

            await progress(45, 'Erguendo esconderijo dos ladrões...');
            this._buildBanditHideout();
            this._buildLabyrinthEntrance();
            this._buildRealmGate();

            await progress(50, 'Plantando floresta densa...');
            if (typeof TreeSystem !== 'undefined') {
                this._trees = new TreeSystem(this.scene, this, {
                    count: this.cfg.treeCount || 55,
                    areaSize: 200,
                    minDistFromCenter: 18,
                    avoidWallInner: (this.cfg.wallRadius || 110) - 8,
                    avoidWallOuter: (this.cfg.wallRadius || 110) + 10,
                    avoidZones: [this._hideoutZone, this._dungeonZone, this._labyZone, this._realmZone].filter(Boolean)
                });
                await this._trees.build(progress);
                if (Array.isArray(this._trees.colliders)) {
                    this.colliders.push(...this._trees.colliders);
                }
            } else {
                await this._buildTrees();
            }

            await progress(70, 'Preparando área...');
            // Vegetação decorativa (arbustos / ervas / flores) removida do Vale

            await progress(88, 'Colocando cristais e baús...');
            this._initCollectibles();

            await progress(92, 'Colocando carruagem destruída...');
            this._buildDestroyedCarriage();

            await progress(95, 'Adicionando atmosfera...');
            this._setupAtmosphere();

            // Menos malhas no passe de sombra (peças minúsculas não projetam sombra visível)
            if (typeof optimizeShadowCasters === 'function') optimizeShadowCasters(this.scene);

            this._built = true;
            await progress(100, 'Vale Selvagem pronto');
        }

        /** Textura procedural de gramado (lâminas + manchas). */
        _createGrassTexture(size = 256) {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');

            // Base verde vivo
            ctx.fillStyle = '#3a7a32';
            ctx.fillRect(0, 0, size, size);

            // Manchas de tom (clareiras / sombra)
            for (let i = 0; i < 90; i++) {
                const x = Math.random() * size;
                const y = Math.random() * size;
                const r = 8 + Math.random() * 28;
                const g = 90 + Math.floor(Math.random() * 80);
                const shade = Math.floor(40 + Math.random() * 50);
                ctx.fillStyle = `rgba(${shade},${g},${30 + Math.floor(Math.random() * 25)},${0.12 + Math.random() * 0.2})`;
                ctx.beginPath();
                ctx.ellipse(x, y, r * 1.4, r * 0.9, Math.random() * Math.PI, 0, Math.PI * 2);
                ctx.fill();
            }

            // Lâminas de grama (traços verticais densos)
            for (let i = 0; i < 5000; i++) {
                const x = Math.random() * size;
                const y = Math.random() * size;
                const h = 3 + Math.random() * 7;
                const lean = (Math.random() - 0.5) * 2.5;
                const bright = Math.random() > 0.55;
                if (bright) {
                    ctx.strokeStyle = `rgba(${60 + Math.random() * 50},${140 + Math.random() * 70},${40 + Math.random() * 30},${0.35 + Math.random() * 0.35})`;
                } else {
                    ctx.strokeStyle = `rgba(${20 + Math.random() * 30},${70 + Math.random() * 40},${20 + Math.random() * 20},${0.25 + Math.random() * 0.3})`;
                }
                ctx.lineWidth = 0.6 + Math.random() * 1.1;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + lean, y - h);
                ctx.stroke();
            }

            // Pontos de luz (destaques)
            for (let i = 0; i < 400; i++) {
                ctx.fillStyle = `rgba(180,220,100,${0.08 + Math.random() * 0.12})`;
                ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1);
            }

            const tex = new THREE.CanvasTexture(canvas);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(28, 28);
            tex.anisotropy = 4;
            tex.needsUpdate = true;
            return tex;
        }

        async _buildTerrain() {
            const { mapSize, segments, waterLevel } = this.cfg;
            const geo = new THREE.PlaneGeometry(mapSize, mapSize, segments, segments);
            geo.rotateX(-Math.PI / 2);

            const pos = geo.attributes.position;
            const colors = [];

            // Tons de gramado (mais verdes / vivos)
            const cGrassLight = new THREE.Color(0x5a9e45);
            const cGrassMid = new THREE.Color(0x3f7d32);
            const cGrassDark = new THREE.Color(0x2d5c28);
            const cDirt = new THREE.Color(0x6b5438);
            const cSand = new THREE.Color(0x8a7a55);
            const cRock = new THREE.Color(0x5a5348);
            const tmp = new THREE.Color();

            for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i);
                const z = pos.getZ(i);
                const y = this.getTerrainHeight(x, z);
                pos.setY(i, y);

                const n1 = this._noiseGen.perlin(x * 0.08, z * 0.08);
                const n2 = this._noiseGen.perlin(x * 0.22, z * 0.22);

                if (y < waterLevel + 0.45) {
                    tmp.copy(cSand);
                } else if (y > 5.5) {
                    tmp.lerpColors(cDirt, cRock, Math.min(1, (y - 5.5) / 2.5));
                } else if (y > 3.2) {
                    // transição grama → terra nas elevações
                    tmp.lerpColors(cGrassMid, cDirt, 0.25 + n1 * 0.2);
                } else {
                    // gramado principal — variação clara/escura
                    const t = 0.45 + n1 * 0.35 + n2 * 0.2;
                    if (t < 0.4) tmp.lerpColors(cGrassDark, cGrassMid, t / 0.4);
                    else if (t < 0.7) tmp.lerpColors(cGrassMid, cGrassLight, (t - 0.4) / 0.3);
                    else tmp.copy(cGrassLight);
                    // clareira central um pouco mais clara
                    const dist = Math.hypot(x, z);
                    if (dist < 18) {
                        tmp.lerp(cGrassLight, 0.25 * (1 - dist / 18));
                    }
                }

                colors.push(tmp.r, tmp.g, tmp.b);
            }

            pos.needsUpdate = true;
            geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            geo.computeVertexNormals();

            const grassMap = this._createGrassTexture(256);
            const terrainMat = new THREE.MeshStandardMaterial({
                map: grassMap,
                vertexColors: true,
                roughness: 0.92,
                metalness: 0.0,
                flatShading: false
            });

            this.terrainMesh = new THREE.Mesh(geo, terrainMat);
            this.terrainMesh.receiveShadow = true;
            this.terrainMesh.castShadow = false;
            this.terrainMesh.name = 'terrain_map2';
            this.scene.add(this.terrainMesh);

            this._buildWater();
        }

        async _buildWater() {
            const { mapSize, waterLevel } = this.cfg;

            const waterGeo = new THREE.PlaneGeometry(mapSize * 1.2, mapSize * 1.2, 64, 64);
            waterGeo.rotateX(-Math.PI / 2);

            const uniforms = {
                time: { value: 0 },
                waveScale: { value: 0.08 },
                waveSpeed: { value: 0.8 },
                waterColor1: { value: new THREE.Color(0x0c4a6e) },
                waterColor2: { value: new THREE.Color(0x164e63) }
            };

            const waterMat = new THREE.ShaderMaterial({
                uniforms: uniforms,
                vertexShader: waterVertexShader,
                fragmentShader: waterFragmentShader,
                transparent: true,
                side: THREE.FrontSide
            });

            this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
            this.waterMesh.position.y = waterLevel;
            this.waterMesh.name = 'water_map2';
            this.waterMesh.receiveShadow = true;
            this.scene.add(this.waterMesh);

            this._waterUniforms = uniforms;
        }

        // --- Muralha perimetral com texturas melhoradas ---

        // --- Muralha perimetral (mesmo estilo da vila / mapa.js) ---

        // --- Muralha perimetral — topo alinhado em todas as seções ---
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

            const wallMat = new THREE.MeshStandardMaterial({
                color: 0x6b7280,
                roughness: 0.92,
                metalness: 0.08
            });
            const trimMat = new THREE.MeshStandardMaterial({
                color: 0x4b5563,
                roughness: 0.85,
                metalness: 0.15
            });
            const woodMat = new THREE.MeshStandardMaterial({
                color: 0x5c3d2e,
                roughness: 0.8,
                metalness: 0.05
            });

            const wallGroup = new THREE.Group();
            wallGroup.name = 'perimeter_wall_map2';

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
            // Parapeito / ameias no mesmo nível em todo o anel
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
                wallGroup.add(block);

                // Base alinhada em altura fixa (não segue o desnível do terreno)
                const baseH = 1.35;
                const base = new THREE.Mesh(
                    new THREE.BoxGeometry(segLen * 1.06, baseH, T + 1.5),
                    trimMat
                );
                base.position.set(x, minGround + baseH * 0.5, z);
                base.rotation.y = rotY;
                wallGroup.add(base);

                // Parapeito no topo alinhado
                const cap = new THREE.Mesh(
                    new THREE.BoxGeometry(segLen * 1.02, 0.5, T + 0.8),
                    trimMat
                );
                cap.position.set(x, capY, z);
                cap.rotation.y = rotY;
                wallGroup.add(cap);

                if (i % 3 === 0) {
                    const merlon = new THREE.Mesh(
                        new THREE.BoxGeometry(segLen * 0.42, 1.25, T * 0.95),
                        wallMat
                    );
                    merlon.position.set(x, merlonY, z);
                    merlon.rotation.y = rotY;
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
                            color: 0xffaa33,
                            emissive: 0xff6600,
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
            // Dentro e fora
            for (const inward of [true, false]) {
                const mesh = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), mat);
                const offset = inward ? -3.2 : 3.2;
                mesh.position.set(Math.sin(a) * (R + offset), y, Math.cos(a) * (R + offset));
                mesh.rotation.y = a + (inward ? Math.PI : 0);
                mesh.renderOrder = 5;
                parent.add(mesh);
            }
        }

        /**
         * Estátua de Tijolos do Ladrão Petrificado (substitui a antiga estátua de pedra).
         */
        _createStoneManStatue(scale = 1) {
            const s = scale;
            const group = new THREE.Group();
            group.name = 'brick_thief_statue';

            const createBrickTex = () => {
                const canvas = document.createElement('canvas');
                canvas.width = 256; canvas.height = 256;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#d4695d';
                ctx.fillRect(0, 0, 256, 256);
                const brickWidth = 48, brickHeight = 24;
                for (let y = 0; y < 256; y += brickHeight) {
                    const offset = (Math.floor(y / brickHeight) % 2) * (brickWidth / 2);
                    for (let x = -brickWidth / 2; x < 256; x += brickWidth) {
                        ctx.strokeStyle = '#8b4d45';
                        ctx.lineWidth = 1;
                        ctx.strokeRect(x + offset, y, brickWidth, brickHeight);
                        ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
                        ctx.fillRect(x + offset, y, brickWidth, brickHeight);
                    }
                }
                const imgData = ctx.getImageData(0, 0, 256, 256);
                const data = imgData.data;
                for (let i = 0; i < data.length; i += 4) {
                    const noise = (Math.random() - 0.5) * 35;
                    data[i] = Math.min(255, Math.max(0, data[i] + noise));
                    data[i+1] = Math.min(255, Math.max(0, data[i+1] + noise * 0.7));
                    data[i+2] = Math.min(255, Math.max(0, data[i+2] + noise * 0.5));
                }
                ctx.putImageData(imgData, 0, 0);
                const texture = new THREE.CanvasTexture(canvas);
                texture.wrapS = THREE.RepeatWrapping;
                texture.wrapT = THREE.RepeatWrapping;
                texture.repeat.set(2.5, 2.5);
                return texture;
            };

            const brickTex = createBrickTex();
            const brickMat = new THREE.MeshStandardMaterial({
                map: brickTex, bumpMap: brickTex, bumpScale: 0.03 * s,
                roughness: 0.88, metalness: 0.0, color: 0xd4695d
            });
            const brickDarkMat = new THREE.MeshStandardMaterial({
                map: brickTex, bumpMap: brickTex, bumpScale: 0.025 * s,
                roughness: 0.9, metalness: 0.0, color: 0xa34f42
            });
            const pedraMat = new THREE.MeshStandardMaterial({
                color: 0x7a8a94, roughness: 0.9, metalness: 0.0,
                map: this._createStoneTexture(128)
            });
            const pedraDarkMat = new THREE.MeshStandardMaterial({
                color: 0x6a7a84, roughness: 0.92, metalness: 0.0
            });
            const eyeMat = new THREE.MeshStandardMaterial({ color: 0x8a9a9a, roughness: 0.85 });
            const pupilMat = new THREE.MeshBasicMaterial({ color: 0x4a5a5a });

            const base = new THREE.Mesh(new THREE.BoxGeometry(1.7 * s, 0.32 * s, 1.7 * s), pedraDarkMat);
            base.position.y = 0.16 * s; base.castShadow = true; base.receiveShadow = true;
            group.add(base);

            const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.58 * s, 0.68 * s, 0.4 * s, 12), pedraMat);
            plinth.position.y = 0.52 * s; plinth.castShadow = true;
            group.add(plinth);

            const yOff = 0.75 * s;
            const limbGeo = new THREE.CylinderGeometry(0.12 * s, 0.1 * s, 1.4 * s, 12);

            const chest = new THREE.Mesh(new THREE.BoxGeometry(1.4 * s, 0.8 * s, 0.75 * s), brickMat);
            chest.position.y = 2.8 * s + yOff; chest.castShadow = true; chest.receiveShadow = true;
            group.add(chest);

            const waist = new THREE.Mesh(new THREE.BoxGeometry(0.9 * s, 0.8 * s, 0.55 * s), brickMat);
            waist.position.y = 2.0 * s + yOff; waist.castShadow = true; waist.receiveShadow = true;
            group.add(waist);

            const shirtMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.63 * s, 0.72 * s, 0.92 * s, 10), brickMat);
            shirtMesh.position.set(0, 2.80 * s + yOff, 0); shirtMesh.castShadow = true;
            group.add(shirtMesh);

            const belt = new THREE.Mesh(new THREE.BoxGeometry(0.96 * s, 0.12 * s, 0.60 * s), pedraDarkMat);
            belt.position.set(0, 2.05 * s + yOff, 0); group.add(belt);

            const collar = new THREE.Mesh(new THREE.TorusGeometry(0.25 * s, 0.05 * s, 8, 16), brickDarkMat);
            collar.rotation.x = Math.PI / 2; collar.position.y = 3.2 * s + yOff; group.add(collar);

            const headGroup = new THREE.Group();
            headGroup.position.y = 3.65 * s + yOff; group.add(headGroup);

            const head = new THREE.Mesh(new THREE.SphereGeometry(0.5 * s, 24, 20), pedraMat);
            head.castShadow = true; headGroup.add(head);

            const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.18 * s, 0.4 * s, 12), brickMat);
            neck.position.y = -0.3 * s; headGroup.add(neck);

            const eyebrowGeo = new THREE.BoxGeometry(0.24 * s, 0.045 * s, 0.035 * s);
            const leftEyebrow = new THREE.Mesh(eyebrowGeo, pedraDarkMat);
            leftEyebrow.position.set(0.18 * s, 0.23 * s, 0.475 * s); leftEyebrow.rotation.z = 0.32;
            headGroup.add(leftEyebrow);
            const rightEyebrow = leftEyebrow.clone();
            rightEyebrow.position.x = -0.18 * s; rightEyebrow.rotation.z = -0.32;
            headGroup.add(rightEyebrow);

            const eyeGeo = new THREE.SphereGeometry(0.095 * s, 12, 12);
            const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
            leftEye.position.set(0.18 * s, 0.08 * s, 0.43 * s); leftEye.scale.set(1.0, 0.55, 0.35);
            headGroup.add(leftEye);
            const leftPupil = new THREE.Mesh(new THREE.SphereGeometry(0.04 * s, 8, 8), pupilMat);
            leftPupil.position.set(0.18 * s, 0.075 * s, 0.49 * s); headGroup.add(leftPupil);
            const rightEye = leftEye.clone(); rightEye.position.x = -0.18 * s; headGroup.add(rightEye);
            const rightPupil = leftPupil.clone(); rightPupil.position.x = -0.18 * s; headGroup.add(rightPupil);

            const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.53 * s, 24, 16), pedraMat);
            beanie.scale.set(1.02, 0.52, 1.02); beanie.position.y = 0.39 * s; beanie.castShadow = true;
            headGroup.add(beanie);

            const shoulderGeo = new THREE.SphereGeometry(0.16 * s, 16, 16);

            const leftArmGroup = new THREE.Group();
            leftArmGroup.position.set(0.72 * s, 3.05 * s + yOff, 0);
            leftArmGroup.rotation.z = 0.05; leftArmGroup.rotation.x = 0.02;
            group.add(leftArmGroup);

            const leftShoulderCap = new THREE.Mesh(shoulderGeo, brickMat);
            leftShoulderCap.scale.set(1.0, 0.9, 1.0); leftShoulderCap.castShadow = true;
            leftArmGroup.add(leftShoulderCap);

            const leftSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.15 * s, 0.4 * s, 12), brickMat);
            leftSleeve.position.y = -0.15 * s; leftArmGroup.add(leftSleeve);

            const leftArm = new THREE.Mesh(limbGeo, brickMat);
            leftArm.position.y = -0.8 * s; leftArm.castShadow = true; leftArmGroup.add(leftArm);

            const rightArmGroup = new THREE.Group();
            rightArmGroup.position.set(-0.72 * s, 3.05 * s + yOff, 0);
            rightArmGroup.rotation.z = -0.05; rightArmGroup.rotation.x = 0.02;
            group.add(rightArmGroup);

            rightArmGroup.add(leftShoulderCap.clone());
            rightArmGroup.add(leftSleeve.clone());
            rightArmGroup.add(leftArm.clone());

            const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.14 * s, 12, 12), brickMat);
            rightHand.scale.set(0.9, 1.1, 0.9); rightHand.position.y = -1.48 * s; rightHand.castShadow = true;
            rightArmGroup.add(rightHand);

            const leftLeg = new THREE.Mesh(limbGeo, brickMat);
            leftLeg.position.set(0.35 * s, 1.0 * s + yOff, 0); leftLeg.castShadow = true; group.add(leftLeg);
            const rightLeg = leftLeg.clone(); rightLeg.position.x = -0.35 * s; group.add(rightLeg);

            [0.35, -0.35].forEach((x) => {
                for (let y = 0.62; y <= 1.35; y += 0.22) {
                    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.125 * s, 0.018 * s, 6, 12), pedraDarkMat);
                    wrap.rotation.x = Math.PI / 2;
                    wrap.position.set(x * s, y * s + yOff, 0);
                    group.add(wrap);
                }
            });

            const makeBoot = (xSide) => {
                const footGroup = new THREE.Group();
                footGroup.position.set(xSide * s, 0.2 * s + yOff, 0);
                const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * s, 0.25 * s, 0.42 * s, 12), brickMat);
                bootShaft.position.set(0, 0.08 * s, 0); bootShaft.castShadow = true; footGroup.add(bootShaft);
                const leftFoot = new THREE.Mesh(new THREE.SphereGeometry(0.29 * s, 16, 12), brickMat);
                leftFoot.scale.set(0.82, 0.62, 1.32); leftFoot.position.set(0, -0.08 * s, 0.18 * s); leftFoot.castShadow = true; footGroup.add(leftFoot);
                const leftSole = new THREE.Mesh(new THREE.SphereGeometry(0.30 * s, 16, 8), brickDarkMat);
                leftSole.scale.set(0.84, 0.20, 1.34); leftSole.position.set(0, -0.25 * s, 0.18 * s); leftSole.castShadow = true; footGroup.add(leftSole);
                const bootBand = new THREE.Mesh(new THREE.TorusGeometry(0.235 * s, 0.025 * s, 8, 12), brickDarkMat);
                bootBand.scale.set(1, 0.72, 1); bootBand.rotation.x = Math.PI / 2; bootBand.position.set(0, 0.23 * s, 0); footGroup.add(bootBand);
                const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.18 * s, 12, 8), brickMat);
                bootToe.scale.set(0.9, 0.65, 1.15); bootToe.position.set(0, -0.03 * s, 0.48 * s); bootToe.rotation.x = -0.12; bootToe.castShadow = true; footGroup.add(bootToe);
                return footGroup;
            };
            group.add(makeBoot(0.35));
            group.add(makeBoot(-0.35));
            return group;
        }

        async _buildRuins() {
            const statuesGroup = new THREE.Group();
            statuesGroup.name = 'brick_statues_map2';

            // Mesmas posições das antigas ruínas → agora estátuas de tijolos do ladrão petrificado
            const statuePositions = [
                { x: -45, z: 35, scale: 1.35, rot: 0.4 },
                { x: 40, z: -30, scale: 1.3, rot: -1.5 }
            ];

            for (const pos of statuePositions) {
                const y = this.getTerrainHeight(pos.x, pos.z);
                if (y < this.cfg.waterLevel + 0.5) continue;

                const statue = this._createStoneManStatue(pos.scale);
                statue.position.set(pos.x, y, pos.z);
                statue.rotation.y = pos.rot;
                statuesGroup.add(statue);

                this.colliders.push({
                    x: pos.x,
                    z: pos.z,
                    radius: 1.2 * pos.scale,
                    type: 'statue'
                });
            }

            this.scene.add(statuesGroup);
            this._groups.push(statuesGroup);
        }

        /**
         * Esconderijo dos Ladrões em ruínas: prédio de pedra carbonizada com paredes
         * desabadas, telhado parcialmente caído, torre quebrada, gaiola de caveira
         * pendurada, caveiras nas estacas, árvores mortas e fogueira apagada.
         * A entrada fica voltada para o centro do vale (+Z), sem rotação: os
         * colisores são caixas alinhadas aos eixos.
         */
        _buildBanditHideout() {
            const hc = this.cfg.hideout || { x: -52, z: -74 };
            const cx = hc.x, cz = hc.z;
            const W = 16, D = 12, H = 5.2, T = 0.9;
            const DOOR_W = 2.6, DOOR_H = 3.4;
            const PITCH = 0.5;
            const RIDGE = Math.tan(PITCH) * (D / 2 + 0.6);

            // Terreno sob a construção: piso acima do ponto mais alto, fundação até o mais baixo
            let minH = Infinity, maxH = -Infinity;
            for (let x = -W / 2 - 1; x <= W / 2 + 1; x += 1) {
                for (let z = -D / 2 - 1; z <= D / 2 + 1; z += 1) {
                    const h = this.getTerrainHeight(cx + x, cz + z);
                    if (h < minH) minH = h;
                    if (h > maxH) maxH = h;
                }
            }
            const floorY = maxH + 0.05;
            const baseY = minH - 0.8;
            // O jogador anda sobre a laje do piso (topo a +0.12) e o terreno ao redor é nivelado
            const hHW = W / 2 + 0.3, hHD = D / 2 + 0.3, hRing = 4;
            this._flatZones = [{ x: cx, z: cz, hw: hHW, hd: hHD, ring: hRing, y: floorY + 0.12 }];

            const group = new THREE.Group();
            group.name = 'bandit_hideout';

            // Texturas procedurais (sem assets): pedra úmida, madeira apodrecida, telha escura, chão de terra
            const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
            const makeTex = (size, rw, rh, draw) => {
                const c = document.createElement('canvas');
                c.width = c.height = size;
                draw(c.getContext('2d'), size, seeded(size * 31 + 7));
                const t = new THREE.CanvasTexture(c);
                t.wrapS = t.wrapT = THREE.RepeatWrapping;
                t.repeat.set(rw, rh);
                t.anisotropy = 4;
                return t;
            };
            // Alvenaria irregular de pedra escura: pedras de tamanhos variados, juntas largas,
            // líquen pálido e escorrimento de umidade
            const stoneTex = makeTex(256, 1.5, 1, (g, S, r) => {
                g.fillStyle = '#16171b'; g.fillRect(0, 0, S, S);
                let y = 0;
                while (y < S) {
                    const h = 26 + r() * 20;
                    let x = -r() * 50;
                    while (x < S) {
                        const w = 34 + r() * 56;
                        const v = Math.floor(r() * 22) - 11;
                        g.fillStyle = `rgb(${62 + v},${64 + v},${70 + v})`;
                        g.fillRect(x + 3, y + 3, w - 6, h - 6);
                        // face da pedra com sombra leve embaixo
                        g.fillStyle = 'rgba(0,0,0,0.25)';
                        g.fillRect(x + 3, y + h - 9, w - 6, 6);
                        x += w;
                    }
                    y += h;
                }
                for (let i = 0; i < 700; i++) {
                    const a = r() * 0.1;
                    g.fillStyle = r() < 0.6 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.4})`;
                    g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
                }
                for (let i = 0; i < 46; i++) {
                    g.fillStyle = r() < 0.7 ? `rgba(120,132,104,${0.15 + r() * 0.2})` : `rgba(60,80,50,${0.2 + r() * 0.2})`;
                    g.beginPath(); g.arc(r() * S, r() * S, 2 + r() * 7, 0, Math.PI * 2); g.fill();
                }
                for (let i = 0; i < 9; i++) {
                    const sx = r() * S;
                    const sg = g.createLinearGradient(0, 0, 0, S * (0.4 + r() * 0.5));
                    sg.addColorStop(0, 'rgba(0,0,0,0.35)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
                    g.fillStyle = sg; g.fillRect(sx, 0, 6 + r() * 10, S);
                }
                const grd = g.createLinearGradient(0, S * 0.6, 0, S);
                grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.5)');
                g.fillStyle = grd; g.fillRect(0, 0, S, S);
            });
            const woodTex = makeTex(256, 1, 1, (g, S, r) => {
                g.fillStyle = '#2a1d13'; g.fillRect(0, 0, S, S);
                const plank = S / 4;
                for (let p = 0; p < 4; p++) {
                    const v = Math.floor(r() * 18) - 9;
                    g.fillStyle = `rgb(${52 + v},${36 + v},${24 + v})`;
                    g.fillRect(p * plank + 1, 0, plank - 2, S);
                    for (let i = 0; i < 26; i++) {
                        g.strokeStyle = `rgba(0,0,0,${0.08 + r() * 0.18})`;
                        g.lineWidth = 0.6 + r();
                        const x0 = p * plank + r() * plank;
                        g.beginPath(); g.moveTo(x0, 0);
                        g.bezierCurveTo(x0 + (r() - 0.5) * 6, S * 0.33, x0 + (r() - 0.5) * 6, S * 0.66, x0 + (r() - 0.5) * 4, S);
                        g.stroke();
                    }
                }
                for (let i = 0; i < 6; i++) {
                    g.fillStyle = 'rgba(10,6,3,0.7)';
                    g.beginPath(); g.ellipse(r() * S, r() * S, 2 + r() * 2, 4 + r() * 4, 0, 0, Math.PI * 2); g.fill();
                }
            });
            const roofTex = makeTex(256, 2, 2, (g, S, r) => {
                g.fillStyle = '#1b1c20'; g.fillRect(0, 0, S, S);
                const rows = 10, sh = S / rows, sw = S / 8;
                for (let row = 0; row < rows; row++) {
                    const off = (row % 2) * sw / 2;
                    for (let x = -sw; x < S + sw; x += sw) {
                        const v = Math.floor(r() * 16) - 8;
                        g.fillStyle = `rgb(${34 + v},${35 + v},${40 + v})`;
                        g.fillRect(x + off + 1, row * sh + 1, sw - 2, sh - 2);
                        if (r() < 0.12) {
                            g.fillStyle = 'rgba(50,70,40,0.5)';
                            g.fillRect(x + off + 1, row * sh + 1, sw - 2, sh - 2);
                        }
                    }
                }
                for (let i = 0; i < 500; i++) {
                    g.fillStyle = `rgba(0,0,0,${r() * 0.15})`;
                    g.fillRect(r() * S, r() * S, 2, 2);
                }
            });
            const floorTex = makeTex(256, 2, 2, (g, S, r) => {
                g.fillStyle = '#2a211a'; g.fillRect(0, 0, S, S);
                for (let i = 0; i < 220; i++) {
                    const v = Math.floor(r() * 30) - 15;
                    g.fillStyle = `rgba(${80 + v},${62 + v},${44 + v},0.5)`;
                    g.beginPath(); g.arc(r() * S, r() * S, 2 + r() * 6, 0, Math.PI * 2); g.fill();
                }
                for (let i = 0; i < 500; i++) {
                    g.fillStyle = `rgba(0,0,0,${r() * 0.25})`;
                    g.fillRect(r() * S, r() * S, 2, 2);
                }
            });

            const mat = (color, rough, extra) => new THREE.MeshStandardMaterial(
                Object.assign({ color, roughness: rough, metalness: 0 }, extra || {})
            );
            const stone = mat(0xe2e6ec, 0.95, { map: stoneTex });
            const stoneDark = mat(0xb8bcc4, 0.97, { map: stoneTex });
            const stoneMoss = mat(0x9fb08a, 0.98, { map: stoneTex });
            const timber = mat(0xd0bca8, 0.92, { map: woodTex });
            const timberDark = mat(0x8c7a6c, 0.95, { map: woodTex });
            const roofMat = mat(0xc0c0c8, 0.9, { map: roofTex });
            const floorMat = mat(0xa09080, 0.97, { map: floorTex });
            const iron = mat(0x2a2d32, 0.6, { metalness: 0.5 });
            const cloth = mat(0x2b0d0e, 0.97, { side: THREE.DoubleSide });
            const bone = mat(0x9c927c, 0.8);
            const ash = mat(0x0d0c0b, 1);
            const ashDecal = mat(0x0d0c0b, 1, { transparent: true, opacity: 0.55, depthWrite: false });
            const emberMat = new THREE.MeshBasicMaterial({ color: 0xb4400f });
            const windowGlow = new THREE.MeshBasicMaterial({ color: 0x8a3210 });
            const eyeGlow = new THREE.MeshBasicMaterial({ color: 0x84cc16 });
            const cobweb = new THREE.MeshBasicMaterial({ color: 0xa8a8a8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });

            // Malha em coordenadas locais (x, z) com y absoluto; r = {x, y, z} rotações opcionais
            const put = (geo, m, x, y, z, r) => {
                const mesh = new THREE.Mesh(geo, m);
                mesh.position.set(cx + x, y, cz + z);
                if (r) {
                    mesh.rotation.x = r.x || 0;
                    mesh.rotation.y = r.y || 0;
                    mesh.rotation.z = r.z || 0;
                }
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                group.add(mesh);
                return mesh;
            };
            const groundAt = (x, z) => this.getTerrainHeight(cx + x, cz + z);
            // Aleatoriedade determinística: a ruína é sempre igual
            let seed = 7;
            const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

            // Fundação rachada e piso
            put(new THREE.BoxGeometry(W + 1.4, floorY - baseY, D + 1.4), stoneDark, 0, (floorY + baseY) / 2, 0);
            put(new THREE.BoxGeometry(W - 2 * T, 0.12, D - 2 * T), floorMat, 0, floorY + 0.06, 0);

            // ── Paredes ──
            const xLeft = -W / 2 + T / 2, xRight = W / 2 - T / 2;
            const zFront = D / 2 - T / 2, zBack = -D / 2 + T / 2;
            const segW = (W - DOOR_W) / 2, segX = DOOR_W / 2 + segW / 2;
            // Paredes inteiras de pedra; o desgaste fica na textura
            put(new THREE.BoxGeometry(W, H + 0.5, T), stone, 0, floorY + (H + 0.5) / 2, zBack);
            put(new THREE.BoxGeometry(T, H, D), stone, xLeft, floorY + H / 2, 0);
            put(new THREE.BoxGeometry(T, H, D), stone, xRight, floorY + H / 2, 0);
            // Frente: porta de madeira no centro, paredes laterais inteiras
            put(new THREE.BoxGeometry(segW, H, T), stone, -segX, floorY + H / 2, zFront);
            put(new THREE.BoxGeometry(segW, H, T), stone, segX, floorY + H / 2, zFront);
            put(new THREE.BoxGeometry(DOOR_W, H - DOOR_H, T), stone, 0, floorY + DOOR_H + (H - DOOR_H) / 2, zFront);

            // Janelas: algumas apagadas, outras com brilho avermelhado
            const windowAt = (x, z, ry, lit) => {
                put(new THREE.BoxGeometry(0.12, 1.4, 1.5), timberDark, x, floorY + 2.9, z, { y: ry });
                if (lit) put(new THREE.BoxGeometry(0.14, 1.0, 1.1), windowGlow, x, floorY + 2.9, z, { y: ry });
            };
            windowAt(-W / 2 - 0.02, -4, 0, false);
            windowAt(W / 2 + 0.02, -4, 0, true);
            windowAt(W / 2 + 0.02, 4.5, 0, true);
            windowAt(-3, -D / 2 - 0.02, Math.PI / 2, false);

            // Porta arrancada: uma folha pendurada aberta, ferragens soltas
            put(new THREE.BoxGeometry(DOOR_W - 0.3, DOOR_H - 0.15, 0.12), timberDark, -DOOR_W / 2 + 0.2, floorY + DOOR_H / 2, zFront + 0.35, { y: 1.1 });
            put(new THREE.BoxGeometry(DOOR_W - 0.3, 0.1, 0.14), iron, -DOOR_W / 2 + 0.2, floorY + 1.0, zFront + 0.35, { y: 1.1 });
            // Tochas apagadas com brasas fracas
            for (const sx of [-1, 1]) {
                const tx = sx * (DOOR_W / 2 + 0.55), tz = D / 2 + 0.6;
                const gy = groundAt(tx, tz);
                put(new THREE.CylinderGeometry(0.07, 0.09, 1.7, 6), timberDark, tx, gy + 0.85, tz, { z: sx * 0.08 });
                put(new THREE.ConeGeometry(0.13, 0.35, 6), emberMat, tx, gy + 1.8, tz);
            }

            // ── Torres ──
            const towerH = H + 2.6;
            const towerBase = (y) => (floorY + y + baseY) / 2;
            // Frente-esquerda: de pé, telhado escuro
            const tLx = -(W / 2 + 0.6), tLz = D / 2 + 0.6;
            put(new THREE.CylinderGeometry(1.5, 1.6, floorY + towerH - baseY, 12), stone, tLx, towerBase(towerH), tLz);
            put(new THREE.ConeGeometry(1.9, 2.4, 10), roofMat, tLx, floorY + towerH + 1.2, tLz);
            // Frente-direita: de pé, levemente torta, com o telhado ainda no lugar
            const tRx = W / 2 + 0.6, tRz = D / 2 + 0.6;
            put(new THREE.CylinderGeometry(1.5, 1.6, floorY + towerH - 0.6 - baseY, 12), stoneDark, tRx, towerBase(towerH - 0.6), tRz, { z: -0.03 });
            put(new THREE.ConeGeometry(1.9, 2.4, 10), roofMat, tRx - 0.05, floorY + towerH - 0.6 + 1.2, tRz, { z: -0.03 });
            // Traseira: um pouco inclinada, mas inteira
            const tBx = W / 2 + 0.8, tBz = -D / 2 - 0.8;
            put(new THREE.CylinderGeometry(1.5, 1.6, floorY + towerH - baseY, 12), stone, tBx, towerBase(towerH), tBz, { z: 0.035 });
            put(new THREE.ConeGeometry(1.9, 2.4, 10), roofMat, tBx + 0.12, floorY + towerH + 1.2, tBz, { z: 0.035 });

            // ── Telhado: água da frente ainda de pé (torta), água de trás caída ──
            const panelL = (D / 2 + 0.6) / Math.cos(PITCH);
            const roofY = floorY + H + RIDGE / 2;
            // Duas águas completas, com a cumeeira inteira
            put(new THREE.BoxGeometry(W + 1.2, 0.25, panelL), roofMat, 0, roofY, D / 4 + 0.3, { x: PITCH });
            put(new THREE.BoxGeometry(W + 1.2, 0.25, panelL), roofMat, 0, roofY, -D / 4 - 0.3, { x: -PITCH });
            put(new THREE.BoxGeometry(W + 0.6, 0.3, 0.35), timber, 0, floorY + H + RIDGE, 0);
            // Empenas nas duas laterais
            const gShape = new THREE.Shape();
            gShape.moveTo(-(D / 2 + 0.6), 0);
            gShape.lineTo(D / 2 + 0.6, 0);
            gShape.lineTo(0, RIDGE);
            gShape.closePath();
            const gableGeo = new THREE.ExtrudeGeometry(gShape, { depth: T, bevelEnabled: false });
            put(gableGeo, stoneDark, W / 2 - T, floorY + H, 0, { y: Math.PI / 2 });
            put(gableGeo, stoneDark, -W / 2, floorY + H, 0, { y: Math.PI / 2 });

            // Gaiola com caveira pendurada na cumeeira por correntes
            const ridgeY = floorY + H + RIDGE;
            const chain = (x, z, len) => put(new THREE.CylinderGeometry(0.025, 0.025, len, 4), iron, x, ridgeY - len / 2, z);
            chain(0.6, 1.2, 2.2);
            chain(0.6 + 0.2, 1.2 + 0.2, 2.2);
            const cageY = ridgeY - 2.5;
            put(new THREE.TorusGeometry(0.42, 0.03, 6, 14), iron, 0.6, cageY, 1.2, { x: Math.PI / 2 });
            put(new THREE.SphereGeometry(0.2, 10, 8), bone, 0.6, cageY, 1.2);

            // ── Interior: mesa, bancos, barris, caixas, suporte de armas, camas ──
            const tableZ = -1.5;
            put(new THREE.BoxGeometry(4.0, 0.12, 1.2), timber, 0, floorY + 0.92, tableZ, { z: 0.02 });
            for (const lx of [-1.8, 1.8]) for (const lz of [-0.45, 0.45]) {
                put(new THREE.BoxGeometry(0.14, 0.9, 0.14), timberDark, lx, floorY + 0.45, tableZ + lz);
            }
            put(new THREE.BoxGeometry(3.8, 0.1, 0.4), timberDark, 0, floorY + 0.48, tableZ - 0.95);
            put(new THREE.BoxGeometry(3.8, 0.1, 0.4), timberDark, 0, floorY + 0.48, tableZ + 0.95, { z: 0.05 });
            put(new THREE.SphereGeometry(0.12, 8, 6), emberMat, 0.5, floorY + 1.1, tableZ);
            for (const [bx, bz] of [[-5.5, -3.0], [-4.7, -3.7], [5.3, -3.2]]) {
                put(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 10), timber, bx, floorY + 0.5, bz);
            }
            // Barril tombado e apodrecido
            put(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 10), timberDark, -2.5, floorY + 0.42, 3.5, { z: Math.PI / 2 });
            put(new THREE.BoxGeometry(0.9, 0.9, 0.9), timber, 4.6, floorY + 0.45, 0.4, { y: 0.2 });
            put(new THREE.BoxGeometry(0.6, 0.6, 0.6), timberDark, 4.6, floorY + 1.2, 0.4, { y: 0.5 });
            put(new THREE.BoxGeometry(0.3, 2.2, 2.4), timberDark, -6.9, floorY + 1.1, -1.0, { z: 0.04 });
            for (const sz of [-0.8, 0, 0.8]) {
                put(new THREE.CylinderGeometry(0.035, 0.035, 2.3, 5), iron, -6.9, floorY + 1.3, -1.0 + sz);
            }
            put(new THREE.BoxGeometry(1.8, 0.14, 0.8), cloth, 5.2, floorY + 0.2, -4.2, { y: 0.3 });
            put(new THREE.BoxGeometry(1.8, 0.14, 0.8), cloth, -5.2, floorY + 0.2, 3.9, { y: -0.2 });
            // Ossos espalhados pelo chão
            for (let k = 0; k < 7; k++) {
                const bxp = -5.5 + rnd() * 11, bzp = -4.5 + rnd() * 9;
                put(new THREE.BoxGeometry(0.12 + rnd() * 0.12, 0.05, 0.4 + rnd() * 0.2), bone, bxp, floorY + 0.09, bzp, { y: rnd() * 3 });
            }
            // Teias de aranha nos cantos
            const webShape = new THREE.Shape();
            webShape.moveTo(0, 0); webShape.lineTo(1.6, 0); webShape.lineTo(0, 1.6); webShape.closePath();
            const webGeo = new THREE.ShapeGeometry(webShape);
            put(webGeo, cobweb, -W / 2 + T, floorY + H - 1.6, -D / 2 + T + 0.02);
            const webR = put(webGeo, cobweb, W / 2 - T, floorY + H - 1.6, -D / 2 + T + 0.02);
            webR.scale.x = -1;

            // Alçapão no piso: leva ao calabouço subterrâneo
            put(new THREE.BoxGeometry(1.3, 0.08, 1.3), timberDark, 3, floorY + 0.16, 2);
            put(new THREE.TorusGeometry(0.28, 0.03, 6, 12), iron, 3, floorY + 0.22, 2, { x: Math.PI / 2 });

            // ── Pátio: fogueira apagada, mastro quebrado, caveiras nas estacas ──
            const fx = -5.0, fz = D / 2 + 3.8, fy = groundAt(fx, fz);
            put(new THREE.CircleGeometry(1.3, 14), ashDecal, fx, fy + 0.03, fz, { x: -Math.PI / 2 });
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                put(new THREE.DodecahedronGeometry(0.22, 0), stoneDark,
                    fx + Math.cos(a) * 0.7, fy + 0.15, fz + Math.sin(a) * 0.7);
            }
            put(new THREE.ConeGeometry(0.25, 0.4, 6), emberMat, fx, fy + 0.22, fz);
            put(new THREE.CylinderGeometry(0.09, 0.09, 1.0, 5), timberDark, fx, fy + 0.1, fz, { x: Math.PI / 2 - 0.5 });
            put(new THREE.CylinderGeometry(0.09, 0.09, 0.8, 5), timberDark, fx + 0.2, fy + 0.1, fz, { x: Math.PI / 2 + 0.6 });
            // Mancha de fuligem no chão em frente à porta
            put(new THREE.CircleGeometry(2.6, 16), ashDecal, 0, groundAt(0, zFront + 3) + 0.03, zFront + 3, { x: -Math.PI / 2 });

            const mx = 9.5, mz = D / 2 + 3.0, my = groundAt(mx, mz);
            put(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6), timberDark, mx, my + 1.6, mz, { z: 0.05 });
            put(new THREE.PlaneGeometry(1.8, 1.0), cloth, mx + 0.9, my + 2.7, mz, { z: -0.25 });
            for (const [bx, bz] of [[-9.0, 8.0], [-8.2, 8.9]]) {
                put(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 10), timber, bx, groundAt(bx, bz) + 0.5, bz);
            }

            // Caveiras em estacas com olhos verdes
            const skullPoles = [[-9.0, 9.0], [1.0, 17.0], [12.0, 11.0]];
            for (const [px, pz] of skullPoles) {
                const py = groundAt(px, pz);
                put(new THREE.CylinderGeometry(0.05, 0.06, 2.6, 5), timberDark, px, py + 1.3, pz);
                put(new THREE.SphereGeometry(0.2, 10, 8), bone, px, py + 2.7, pz);
                put(new THREE.SphereGeometry(0.035, 6, 5), eyeGlow, px - 0.07, py + 2.72, pz + 0.17);
                put(new THREE.SphereGeometry(0.035, 6, 5), eyeGlow, px + 0.07, py + 2.72, pz + 0.17);
            }

            // Árvores mortas em volta
            const deadTrees = [[-13.0, 2.0], [15.0, 4.0], [-9.0, 17.0], [17.0, 18.0]];
            for (const [tx, tz] of deadTrees) {
                const ty = groundAt(tx, tz);
                put(new THREE.CylinderGeometry(0.14, 0.24, 4.2, 6), timberDark, tx, ty + 2.1, tz, { z: 0.05 });
                put(new THREE.CylinderGeometry(0.04, 0.06, 1.4, 4), timberDark, tx + 0.3, ty + 3.4, tz, { z: -0.9 });
                put(new THREE.CylinderGeometry(0.04, 0.06, 1.2, 4), timberDark, tx - 0.25, ty + 2.9, tz - 0.2, { z: 0.8, x: 0.3 });
            }

            // Entulho e tábuas quebradas pelo pátio
            for (let k = 0; k < 8; k++) {
                const rx = -14 + rnd() * 30, rz = -6 + rnd() * 24;
                put(new THREE.DodecahedronGeometry(0.2 + rnd() * 0.3, 0), stoneDark, rx, groundAt(rx, rz) + 0.12, rz, { x: rnd() * 3, y: rnd() * 3 });
            }
            for (let k = 0; k < 2; k++) {
                const rx = -12 + rnd() * 26, rz = -2 + rnd() * 18;
                put(new THREE.BoxGeometry(1.6, 0.12, 0.25), timberDark, rx, groundAt(rx, rz) + 0.08, rz, { y: rnd() * 3, z: 0.1 });
            }

            // ── Colisores (mesma convenção do resto do mapa) ──
            const boxC = (x, z, hw, hd) => this.colliders.push({ x: cx + x, z: cz + z, halfW: hw, halfD: hd, type: 'hideout' });
            const circC = (x, z, r) => this.colliders.push({ x: cx + x, z: cz + z, radius: r, type: 'hideout' });
            boxC(0, zBack, W / 2, T / 2);
            boxC(xLeft, 0, T / 2, D / 2);
            boxC(xRight, 0, T / 2, D / 2);
            boxC(-segX, zFront, segW / 2, T / 2);
            boxC(segX, zFront, segW / 2, T / 2);
            circC(tLx, tLz, 1.6);
            circC(tRx, tRz, 1.6);
            circC(tBx, tBz, 1.6);
            boxC(0, tableZ, 2.1, 0.7);
            boxC(0, tableZ - 0.95, 1.9, 0.25);
            boxC(0, tableZ + 0.95, 1.9, 0.25);
            circC(-5.5, -3.0, 0.45); circC(-4.7, -3.7, 0.45); circC(5.3, -3.2, 0.45);
            circC(-2.5, 3.5, 0.5);
            circC(4.6, 0.4, 0.65);
            boxC(-6.9, -1.0, 0.3, 1.2);
            circC(fx, fz, 0.9);
            circC(mx, mz, 0.3);
            circC(-9.0, 8.0, 0.45); circC(-8.2, 8.9, 0.45);
            for (const [tx, tz] of deadTrees) circC(tx, tz, 0.4);

            this.scene.add(group);
            this._groups.push(group);

            // Nivela o terreno já gerado sob o covil, para o piso e o chão de fora baterem
            const tGeo = this.terrainMesh && this.terrainMesh.geometry;
            if (tGeo) {
                const p = tGeo.attributes.position;
                const lim = Math.max(hHW, hHD) + hRing;
                for (let i = 0; i < p.count; i++) {
                    const px = p.getX(i), pz = p.getZ(i);
                    if (Math.abs(px - cx) < lim && Math.abs(pz - cz) < lim) {
                        // Dentro da construção o terreno fica abaixo da laje (evita z-fighting)
                        const inside = Math.abs(px - cx) <= hHW && Math.abs(pz - cz) <= hHD;
                        p.setY(i, this.getTerrainHeight(px, pz) - (inside ? 0.14 : 0));
                    }
                }
                p.needsUpdate = true;
                tGeo.computeVertexNormals();
            }

            // Calabouço subterrâneo com reféns (sob o terreno, acessado pelo alçapão)
            this._buildDungeon({
                stone, stoneDark, timber, timberDark, iron, bone, cloth, ash, emberMat, cobweb,
                cx, cz, floorY
            });

            // Bandidos de guarda no pátio (somados aos do vale em index.html)
            this.hideoutSpawns = [
                { x: cx - 5.0, z: cz + 13.0, type: 'bandit' },
                { x: cx + 4.5, z: cz + 12.0, type: 'bandit' },
                { x: cx + 11.5, z: cz + 6.0, type: 'archer' },
                { x: cx - 10.5, z: cz + 4.0, type: 'archer' },
                { x: cx - 2.0, z: cz + 15.5, type: 'leader' }
            ];
            // Zona onde a floresta não nasce
            this._hideoutZone = { x: cx, z: cz, r: 18 };
        }

        /**
         * Calabouço do covil: sala fechada em y = -30, sob o terreno (fora da área do vale).
         * Acesso pelo alçapão no piso do covil e volta por uma escada. Três reféns amarrados
         * à parede do fundo; libertá-los dá ouro e XP.
         */
        _buildDungeon(M) {
            const DX = 62, DZ = 62, DY = -30;
            const RW = 15, RD = 11, RH = 4.6, T = 1;
            const hw = RW / 2, hd = RD / 2;
            this._dungeonZone = { x: DX, z: DZ, r: 17 };
            if (!this._flatZones) this._flatZones = [];
            this._flatZones.push({ x: DX, z: DZ, hw: hw + 0.3, hd: hd + 0.3, ring: 0, y: DY + 0.12, yMin: DY - 6, yMax: DY + RH + 2 });

            const dg = new THREE.Group();
            dg.name = 'dungeon_covil';
            // Coordenadas locais: x/z relativos ao centro, y relativo ao nível do calabouço
            const put = (geo, m, x, y, z, r) => {
                const mesh = new THREE.Mesh(geo, m);
                mesh.position.set(DX + x, DY + y, DZ + z);
                if (r) { mesh.rotation.x = r.x || 0; mesh.rotation.y = r.y || 0; mesh.rotation.z = r.z || 0; }
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                dg.add(mesh);
                return mesh;
            };
            // Só valem enquanto o jogador estiver no nível do calabouço (não na superfície acima)
            const yMax = DY + RH + 2;
            const boxC = (x, z, hx, hz) => this.colliders.push({ x: DX + x, z: DZ + z, halfW: hx, halfD: hz, type: 'dungeon', yMax });
            const circC = (x, z, r) => this.colliders.push({ x: DX + x, z: DZ + z, radius: r, type: 'dungeon', yMax });
            // Teto: impede a câmera de subir para fora do calabouço
            this.colliders.push({ x: DX, z: DZ, ceilHW: hw + T, ceilHD: hd + T, ceilY: DY + RH, yMax, type: 'dungeon_ceiling' });
            const mk = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
            const hairMat = mk(0x2a1a10, 0.9);
            const skinMat = mk(0xc49476, 0.85);
            const ropeMat = mk(0x6b4f2a, 0.95);
            const glowTex = (() => {
                const c = document.createElement('canvas');
                c.width = c.height = 64;
                const g = c.getContext('2d');
                const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
                gr.addColorStop(0, 'rgba(255,150,60,0.9)');
                gr.addColorStop(1, 'rgba(255,120,40,0)');
                g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
                return new THREE.CanvasTexture(c);
            })();
            const tagTex = (text, color) => {
                const c = document.createElement('canvas');
                c.width = 256; c.height = 64;
                const g = c.getContext('2d');
                g.fillStyle = 'rgba(0,0,0,0.65)';
                g.fillRect(0, 0, 256, 64);
                g.fillStyle = color;
                g.font = 'bold 34px sans-serif';
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillText(text, 128, 34);
                return new THREE.CanvasTexture(c);
            };
            const tagSprite = (text, color, visible) => {
                const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex(text, color), transparent: true, depthWrite: false }));
                s.scale.set(1.5, 0.375, 1);
                s.visible = visible;
                return s;
            };

            // Piso, teto e paredes de pedra
            const dungeonFloor = new THREE.MeshStandardMaterial({ color: 0x4a4742, roughness: 0.98, metalness: 0, map: M.stoneDark.map });
            put(new THREE.BoxGeometry(RW + 2 * T, 1, RD + 2 * T), dungeonFloor, 0, -0.5, 0);
            put(new THREE.BoxGeometry(RW + 2 * T, T, RD + 2 * T), M.stoneDark, 0, RH + T / 2, 0);
            put(new THREE.BoxGeometry(RW + 2 * T, RH, T), M.stone, 0, RH / 2, -(hd + T / 2));
            put(new THREE.BoxGeometry(RW + 2 * T, RH, T), M.stone, 0, RH / 2, hd + T / 2);
            put(new THREE.BoxGeometry(T, RH, RD), M.stone, -(hw + T / 2), RH / 2, 0);
            put(new THREE.BoxGeometry(T, RH, RD), M.stone, hw + T / 2, RH / 2, 0);
            boxC(0, -(hd + T / 2), RW / 2 + T, T / 2);
            boxC(0, hd + T / 2, RW / 2 + T, T / 2);
            boxC(-(hw + T / 2), 0, T / 2, hd);
            boxC(hw + T / 2, 0, T / 2, hd);

            // Teias nos cantos do fundo
            const webShape = new THREE.Shape();
            webShape.moveTo(0, 0); webShape.lineTo(1.6, 0); webShape.lineTo(0, 1.6); webShape.closePath();
            const webGeo = new THREE.ShapeGeometry(webShape);
            put(webGeo, M.cobweb, -hw + 0.02, RH - 0.02, -hd + 0.02).scale.set(1, -1, 1);
            put(webGeo, M.cobweb, hw - 0.02, RH - 0.02, -hd + 0.02).scale.set(-1, -1, 1);

            // Tochas com brilho quente nas duas paredes laterais
            for (const sx of [-1, 1]) {
                const tx = sx * (hw - 0.25), tz = -1.5;
                put(new THREE.BoxGeometry(0.5, 0.1, 0.1), M.timberDark, tx - sx * 0.2, 2.6, tz);
                put(new THREE.ConeGeometry(0.16, 0.4, 6), M.emberMat, tx - sx * 0.2, 2.9, tz);
                const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
                glow.scale.set(2.2, 2.2, 1);
                glow.position.set(DX + tx - sx * 0.2, DY + 3.0, DZ + tz);
                dg.add(glow);
            }

            // Escada encostada na parede esquerda, subindo até um alçapão no teto
            const ladX = -hw + 0.2, ladZ = -2;
            for (const s of [-0.28, 0.28]) put(new THREE.BoxGeometry(0.07, RH, 0.07), M.timber, ladX, RH / 2, ladZ + s);
            for (let y = 0.4; y < RH - 0.2; y += 0.45) put(new THREE.BoxGeometry(0.07, 0.06, 0.7), M.timber, ladX, y, ladZ);
            put(new THREE.BoxGeometry(1.0, 0.08, 1.0), M.timberDark, ladX, RH - 0.03, ladZ);

            // Mesa de comida com tigelas, bancos, barril e caixa
            put(new THREE.BoxGeometry(3.2, 0.1, 1.2), M.timber, 2.8, 0.9, 2.0);
            for (const lx of [-1.45, 1.45]) for (const lz of [-0.5, 0.5]) put(new THREE.BoxGeometry(0.12, 0.9, 0.12), M.timberDark, 2.8 + lx, 0.45, 2.0 + lz);
            for (const bx of [2.2, 3.4]) put(new THREE.SphereGeometry(0.1, 8, 6), M.bone, bx, 1.0, 2.0);
            put(new THREE.BoxGeometry(2.4, 0.1, 0.4), M.timberDark, 2.8, 0.45, 2.9);
            put(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 10), M.timber, -4.5, 0.5, 3.0);
            put(new THREE.BoxGeometry(0.9, 0.9, 0.9), M.timber, 5.0, 0.45, -2.0);
            circC(-4.5, 3.0, 0.45);
            boxC(2.8, 2.0, 1.6, 0.6);
            boxC(5.0, -2.0, 0.45, 0.45);

            // Correntes pendendo do teto com um gancho
            put(new THREE.CylinderGeometry(0.025, 0.025, 2.2, 4), M.iron, 0.5, RH - 1.1, -1.8);
            put(new THREE.TorusGeometry(0.16, 0.03, 6, 12), M.iron, 0.5, RH - 2.3, -1.8);

            // Ossos e crânios no chão
            let seed = 11;
            const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
            for (let k = 0; k < 9; k++) {
                const bx = -6 + rnd() * 12, bz = -3 + rnd() * 6;
                put(new THREE.BoxGeometry(0.12 + rnd() * 0.1, 0.05, 0.4 + rnd() * 0.2), M.bone, bx, 0.03, bz, { y: rnd() * 3 });
            }
            put(new THREE.SphereGeometry(0.16, 10, 8), M.bone, -5.2, 0.16, 1.2);
            put(new THREE.SphereGeometry(0.16, 10, 8), M.bone, -4.7, 0.16, 1.8);

            // Reféns amarrados e sentados contra a parede do fundo
            const hostages = [];
            const makeHostage = (lx, shirt, hair, label) => {
                const hg = new THREE.Group();
                hg.position.set(DX + lx, DY, DZ - hd + 0.3);
                const cloth = mk(shirt, 0.95);
                const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.62, 0.3), cloth);
                torso.position.set(0, 0.62, 0);
                const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.8), mk(0x2e2a26, 0.95));
                legs.position.set(0, 0.12, 0.35);
                const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), skinMat);
                head.position.set(0, 1.1, 0.05);
                const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.215, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mk(hair, 0.9));
                hairM.position.set(0, 1.13, 0.03);
                hairM.material = hairMat;
                for (const sx of [-1, 1]) {
                    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.16), skinMat);
                    arm.position.set(sx * 0.3, 0.6, -0.14);
                    hg.add(arm);
                }
                const ropes = new THREE.Group();
                for (const ry of [0.5, 0.75]) {
                    const r = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.025, 6, 16), ropeMat);
                    r.rotation.x = Math.PI / 2;
                    r.position.set(0, ry, 0);
                    ropes.add(r);
                }
                const tagCaptive = tagSprite('Refém', '#fbbf24', true);
                const tagFree = tagSprite('Libertado', '#84cc16', false);
                for (const t of [tagCaptive, tagFree]) t.position.set(0, 1.6, 0);
                hg.add(torso, legs, head, hairM, ropes, tagCaptive, tagFree);
                dg.add(hg);
                // Argola na parede e corrente até o tornozelo
                put(new THREE.TorusGeometry(0.1, 0.02, 5, 10), M.iron, lx + 0.7, 0.6, -hd + 0.06);
                const h = { group: hg, ropes, tagCaptive, tagFree, done: false, label };
                hostages.push(h);
                circC(lx, -hd + 0.3, 0.32);
                return h;
            };
            makeHostage(-4.2, 0x5a4a3a, 0x3a2414, 'Refém');
            makeHostage(0.6, 0x4a3838, 0x6a5a3a, 'Refém');
            makeHostage(4.6, 0x3a4450, 0x1a1410, 'Refém');

            this.scene.add(dg);
            this._groups.push(dg);

            // Pontos de interação do calabouço e do alçapão do covil
            const pts = (this._dungeonPts = []);
            const teleport = (g, x, y, z) => {
                const p = g.player;
                if (!p) return;
                p.position.set(x, y, z);
                if (p.velocity && p.velocity.set) p.velocity.set(0, 0, 0);
                if (p.group) p.group.position.copy(p.position);
            };
            pts.push({
                kind: 'hatch', x: M.cx + 3, z: M.cz + 2, y: M.floorY, radius: 1.8,
                label: 'Descer ao calabouço',
                run: (g) => {
                    teleport(g, DX - 4.6, DY + 0.12, DZ - 1.0);
                    g.showToast('Escuridão e cheiro de mofo... um calabouço', 'amber');
                }
            });
            pts.push({
                kind: 'ladder', x: DX + ladX + 0.9, z: DZ + ladZ, y: DY, radius: 1.8,
                label: 'Subir pela escada ao covil',
                run: (g) => {
                    teleport(g, M.cx + 3, M.floorY + 0.12, M.cz + 3.4);
                    g.showToast('De volta ao covil dos ladrões', 'amber');
                }
            });
            const total = hostages.length;
            for (const h of hostages) {
                const pt = {
                    kind: 'hostage', x: h.group.position.x, z: DZ - hd + 1.3, y: DY, radius: 1.9,
                    label: 'Libertar refém',
                    run: (g) => {
                        if (h.done) return;
                        h.done = true;
                        pt.done = true;
                        h.ropes.visible = false;
                        h.tagCaptive.visible = false;
                        h.tagFree.visible = true;
                        const n = hostages.filter(q => q.done).length;
                        const p = g.player;
                        if (p) {
                            p.gold = (p.gold || 0) + 40;
                            if (typeof p.gainXP === 'function') p.gainXP(30);
                            else p.xp = (p.xp || 0) + 30;
                        }
                        g.showToast(n < total
                            ? `Refém libertado (${n}/${total}) +40 ouro e +30 XP`
                            : 'Todos os reféns foram libertados! +40 ouro e +30 XP', 'amber');
                    }
                };
                pts.push(pt);
            }
        }

        /** Ponto de interação do calabouço/alçapão mais próximo do jogador (ou null). */
        getDungeonInteract(px, py, pz) {
            const pts = this._dungeonPts;
            if (!pts) return null;
            let best = null, bd = Infinity;
            for (const pt of pts) {
                if (pt.done) continue;
                if (Math.abs(py - pt.y) > 3) continue;
                const dx = px - pt.x, dz = pz - pt.z;
                const d2 = dx * dx + dz * dz;
                if (d2 < pt.radius * pt.radius && d2 < bd) { bd = d2; best = pt; }
            }
            return best ? { label: best.label, run: best.run } : null;
        }

        /** Arco de entrada do Labirinto dos Monstros (mapa 6), na mata da Vale. */
        _buildLabyrinthEntrance() {
            const e = (typeof LABIRINTO_ENTRANCE !== 'undefined') ? LABIRINTO_ENTRANCE : { x: 80, z: 30 };
            const x = e.x, z = e.z;
            const y = this.getTerrainHeight(x, z);
            const stone = new THREE.MeshStandardMaterial({ color: 0x4a4740, roughness: 0.95, metalness: 0 });
            const dark = new THREE.MeshStandardMaterial({ color: 0x1d1b17, roughness: 1, metalness: 0 });
            const glow = new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.75, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
            const group = new THREE.Group();
            group.position.set(x, y, z);

            // Duas colunas e a verga do arco (sentido leste-oeste, de frente para o sul)
            for (const sx of [-1.6, 1.6]) {
                const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.2, 1.1), stone);
                col.position.set(sx, 2.1, 0);
                col.castShadow = true;
                group.add(col);
                this.colliders.push({ x: x + sx, z: z, halfW: 0.55, halfD: 0.55, type: 'lab_gate' });
            }
            const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.9, 1.2), dark);
            lintel.position.set(0, 4.45, 0);
            lintel.castShadow = true;
            group.add(lintel);
            // Runa brilhante no chão, marcando o ponto de interação
            const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.9, 32), glow);
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(0, 0.06, 1.2);
            group.add(ring);

            this.scene.add(group);
            this._labyGroup = group;
            this._labyZone = { x, z, r: 5 };
            if (!this._dungeonPts) this._dungeonPts = [];
            this._dungeonPts.push({
                kind: 'labyrinth', x, z: z + 1.2, y, radius: 2.4,
                label: 'Entrar no Labirinto dos Monstros',
                run: (g) => Labirinto.enter(g)
            });
        }

        /** Portão direto para o Reino Demoníaco (mapa 7), na Vale Selvagem. */
        _buildRealmGate() {
            const g = (typeof REINO_VALE_GATE !== 'undefined') ? REINO_VALE_GATE : { x: 60, z: 0 };
            const x = g.x, z = g.z;
            const y = this.getTerrainHeight(x, z);
            const stone = new THREE.MeshStandardMaterial({ color: 0x2a1c1a, roughness: 0.9, metalness: 0.1 });
            const dark = new THREE.MeshStandardMaterial({ color: 0x140a0a, roughness: 1, metalness: 0 });
            const glow = new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
            const group = new THREE.Group();
            group.position.set(x, y, z);
            for (const sx of [-1.7, 1.7]) {
                const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 4.6, 12), stone);
                p.position.set(sx, 2.3, 0);
                p.castShadow = true;
                group.add(p);
                this.colliders.push({ x: x + sx, z, halfW: 0.6, halfD: 0.6, type: 'realm_gate' });
            }
            const top = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.7, 0.8), dark);
            top.position.set(0, 4.75, 0);
            top.castShadow = true;
            group.add(top);
            const swirl = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32), glow);
            swirl.position.set(0, 2.3, 0.05);
            group.add(swirl);
            // Chama no chão, marcando o ponto de entrada
            const flame = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.7, 32), glow);
            flame.rotation.x = -Math.PI / 2;
            flame.position.set(0, 0.06, 1.2);
            group.add(flame);
            this.scene.add(group);
            this._realmGroup = group;
            this._realmZone = { x, z, r: 6 };
            this._dungeonPts.push({
                kind: 'realm_gate', x, z: z + 1.2, y, radius: 2.6,
                label: 'Entrar no Reino Demoníaco',
                run: (gm) => ReinoDemoniaco.enter(gm)
            });
        }

        async _buildTrees() {
            // InstancedMesh: poucas draw calls (antes: 200 árvores × 4 meshes)
            const { treeCount } = this.cfg;
            const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 4.2, 5);
            const leafGeo = new THREE.ConeGeometry(2.4, 3.2, 6);
            const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.92, metalness: 0.02 });
            const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.88, metalness: 0 });

            const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
            const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, treeCount * 2);
            trunkInst.name = 'trees_trunk_map2';
            leafInst.name = 'trees_leaf_map2';
            // sem castShadow em massa (grande ganho de FPS)

            let placed = 0;
            let leafI = 0;
            const dummy = _dummy;
            for (let i = 0; i < treeCount * 3 && placed < treeCount; i++) {
                const a = Math.random() * Math.PI * 2;
                const r = 20 + Math.random() * 80;
                const x = Math.cos(a) * r;
                const z = Math.sin(a) * r;
                const y = this.getTerrainHeight(x, z);
                if (y < this.cfg.waterLevel + 0.8 || Math.hypot(x, z) < 16) continue;

                const s = 0.85 + Math.random() * 0.45;
                dummy.position.set(x, y + 1.95 * s, z); // base no chão (tronco h=4.2)
                dummy.scale.set(s, s, s);
                dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
                dummy.updateMatrix();
                trunkInst.setMatrixAt(placed, dummy.matrix);

                // 2 camadas de folhagem
                for (let j = 0; j < 2; j++) {
                    dummy.position.set(x, y + (3.8 + j * 1.5) * s, z);
                    dummy.scale.set(s * (1 - j * 0.18), s, s * (1 - j * 0.18));
                    dummy.rotation.set(0, Math.random() * Math.PI, (Math.random() - 0.5) * 0.15);
                    dummy.updateMatrix();
                    leafInst.setMatrixAt(leafI++, dummy.matrix);
                }
                placed++;
            }
            trunkInst.count = placed;
            leafInst.count = leafI;
            trunkInst.instanceMatrix.needsUpdate = true;
            leafInst.instanceMatrix.needsUpdate = true;

            this.scene.add(trunkInst);
            this.scene.add(leafInst);
            this._instanced.push(trunkInst, leafInst);
        }

        async _buildVegetation() {
            // Arbustos, ervas e flores decorativas removidos (não coletáveis)
            return;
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



        /**
         * Erva medicinal detalhada: caule, folhas lanceoladas, flores
         * e brilho mágico suave (missão da Curandeira).
         * @param {number} scale
         * @returns {THREE.Group}
         */
        _createMedicinalHerb(scale = 1) {
            const s = scale;
            const group = new THREE.Group();
            group.name = 'medicinal_herb';

            const stemMat = new THREE.MeshStandardMaterial({
                color: 0x3f7a2e,
                roughness: 0.85,
                metalness: 0.02
            });
            const leafMat = new THREE.MeshStandardMaterial({
                color: 0x22c55e,
                emissive: 0x14532d,
                emissiveIntensity: 0.18,
                roughness: 0.72,
                metalness: 0.0,
                side: THREE.DoubleSide
            });
            const leafDarkMat = new THREE.MeshStandardMaterial({
                color: 0x166534,
                emissive: 0x052e16,
                emissiveIntensity: 0.12,
                roughness: 0.8,
                side: THREE.DoubleSide
            });
            const flowerMat = new THREE.MeshStandardMaterial({
                color: 0xa3e635,
                emissive: 0x65a30d,
                emissiveIntensity: 0.45,
                roughness: 0.4,
                metalness: 0.05
            });
            const berryMat = new THREE.MeshStandardMaterial({
                color: 0xf472b6,
                emissive: 0xdb2777,
                emissiveIntensity: 0.25,
                roughness: 0.4
            });

            // Caule principal
            const stem = new THREE.Mesh(
                new THREE.CylinderGeometry(0.035 * s, 0.055 * s, 0.95 * s, 6),
                stemMat
            );
            stem.position.y = 0.48 * s;
            stem.rotation.z = 0.06;
            stem.castShadow = true;
            group.add(stem);

            // Ramificação
            const stem2 = new THREE.Mesh(
                new THREE.CylinderGeometry(0.022 * s, 0.032 * s, 0.42 * s, 5),
                stemMat
            );
            stem2.position.set(0.12 * s, 0.72 * s, 0.02 * s);
            stem2.rotation.z = -0.55;
            stem2.rotation.x = 0.15;
            stem2.castShadow = true;
            group.add(stem2);

            // Folha lanceolada
            const makeLeaf = (w, h, mat) => {
                const shape = new THREE.Shape();
                shape.moveTo(0, 0);
                shape.quadraticCurveTo(w * 0.55, h * 0.25, w * 0.48, h * 0.55);
                shape.quadraticCurveTo(w * 0.22, h * 0.92, 0, h);
                shape.quadraticCurveTo(-w * 0.22, h * 0.92, -w * 0.48, h * 0.55);
                shape.quadraticCurveTo(-w * 0.55, h * 0.25, 0, 0);
                const geo = new THREE.ShapeGeometry(shape);
                const mesh = new THREE.Mesh(geo, mat);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                return mesh;
            };

            const leafPositions = [
                // x, y, z, rotY, rotX, rotZ, scale, dark
                [0.18, 0.28, 0.05, 0.9, -0.55, 0.25, 0.85, false],
                [-0.16, 0.35, -0.08, -1.1, -0.5, -0.3, 0.9, true],
                [0.14, 0.52, 0.1, 1.4, -0.65, 0.15, 0.75, false],
                [-0.2, 0.58, 0.02, -0.7, -0.7, -0.2, 0.8, false],
                [0.08, 0.75, -0.12, 2.1, -0.45, 0.35, 0.7, true],
                [-0.1, 0.82, 0.08, -2.3, -0.55, -0.25, 0.65, false],
                [0.22, 0.68, -0.05, 0.4, -0.8, 0.4, 0.6, true],
                [0.05, 0.95, 0.0, 0.0, -0.35, 0.1, 0.55, false]
            ];

            leafPositions.forEach(([x, y, z, ry, rx, rz, sc, dark]) => {
                const leaf = makeLeaf(0.22 * s * sc, 0.38 * s * sc, dark ? leafDarkMat : leafMat);
                leaf.position.set(x * s, y * s, z * s);
                leaf.rotation.set(rx, ry, rz);
                group.add(leaf);
            });

            // Flores / botões no topo
            const flowerPositions = [
                [0.02, 1.05, 0.0, 1.0],
                [0.28, 0.88, 0.04, 0.75],
                [-0.12, 0.98, -0.06, 0.7],
                [0.15, 0.78, 0.12, 0.55]
            ];
            flowerPositions.forEach(([x, y, z, sc]) => {
                const center = new THREE.Mesh(
                    new THREE.SphereGeometry(0.045 * s * sc, 6, 5),
                    flowerMat
                );
                center.position.set(x * s, y * s, z * s);
                group.add(center);
                for (let p = 0; p < 5; p++) {
                    const ang = (p / 5) * Math.PI * 2;
                    const petal = new THREE.Mesh(
                        new THREE.SphereGeometry(0.038 * s * sc, 5, 4),
                        flowerMat
                    );
                    petal.position.set(
                        x * s + Math.cos(ang) * 0.055 * s * sc,
                        y * s + 0.01 * s,
                        z * s + Math.sin(ang) * 0.055 * s * sc
                    );
                    petal.scale.set(1, 0.55, 1);
                    group.add(petal);
                }
            });

            // Bagas rosa (detalhe medicinal)
            const berryPositions = [
                [0.1, 0.62, -0.1],
                [-0.18, 0.48, 0.06],
                [0.2, 0.4, 0.08]
            ];
            berryPositions.forEach(([x, y, z]) => {
                const berry = new THREE.Mesh(
                    new THREE.SphereGeometry(0.032 * s, 6, 5),
                    berryMat
                );
                berry.position.set(x * s, y * s, z * s);
                berry.castShadow = true;
                group.add(berry);
            });

            // Base de terra
            const base = new THREE.Mesh(
                new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 0.08 * s, 7),
                new THREE.MeshStandardMaterial({
                    color: 0x5c4033,
                    roughness: 0.95
                })
            );
            base.position.y = 0.03 * s;
            group.add(base);

            group.userData = {
                type: 'herb',
                baseY: 0
            };
            return group;
        }

        /**
         * Cristal místico com núcleo + 2–3 fragmentos laterais (detalhe moderado).
         * @param {number} scale
         * @returns {THREE.Group}
         */
        _createCrystal(scale = 1) {
            const s = scale;
            const group = new THREE.Group();
            group.name = 'mystic_crystal';

            const mat = new THREE.MeshStandardMaterial({
                color: 0x22d3ee,
                emissive: 0x0891b2,
                emissiveIntensity: 0.5,
                roughness: 0.18,
                metalness: 0.15,
                transparent: true,
                opacity: 0.92
            });
            const matDark = new THREE.MeshStandardMaterial({
                color: 0x0e7490,
                emissive: 0x155e75,
                emissiveIntensity: 0.35,
                roughness: 0.25,
                metalness: 0.2
            });

            // Núcleo principal
            const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55 * s, 0), mat);
            core.position.y = 0.55 * s;
            core.rotation.y = 0.4;
            core.castShadow = true;
            group.add(core);

            // Fragmento alto fino
            const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.28 * s, 0), mat);
            tip.position.set(0.12 * s, 1.05 * s, -0.08 * s);
            tip.scale.set(0.55, 1.15, 0.55);
            tip.rotation.set(0.2, 0.8, 0.15);
            tip.castShadow = true;
            group.add(tip);

            // Fragmentos laterais menores
            const sideA = new THREE.Mesh(new THREE.OctahedronGeometry(0.22 * s, 0), matDark);
            sideA.position.set(-0.32 * s, 0.42 * s, 0.1 * s);
            sideA.scale.set(0.7, 0.9, 0.7);
            sideA.rotation.set(-0.3, 1.2, 0.4);
            group.add(sideA);

            const sideB = new THREE.Mesh(new THREE.OctahedronGeometry(0.18 * s, 0), matDark);
            sideB.position.set(0.28 * s, 0.35 * s, 0.18 * s);
            sideB.scale.set(0.65, 0.8, 0.65);
            sideB.rotation.set(0.25, -0.6, -0.2);
            group.add(sideB);

            // Base rochosa discreta
            const base = new THREE.Mesh(
                new THREE.DodecahedronGeometry(0.22 * s, 0),
                new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9, metalness: 0.1 })
            );
            base.position.y = 0.08 * s;
            base.scale.set(1.2, 0.55, 1.2);
            group.add(base);

            return group;
        }

        /**
         * Minério: pedra principal + veios e fragmentos (detalhe moderado).
         * @param {number} scale
         * @returns {THREE.Group}
         */
        _createOre(scale = 1) {
            const s = scale;
            const group = new THREE.Group();
            group.name = 'ore_rock';

            const rockMat = new THREE.MeshStandardMaterial({
                color: 0x78716c,
                roughness: 0.88,
                metalness: 0.15
            });
            const oreMat = new THREE.MeshStandardMaterial({
                color: 0xd97706,
                emissive: 0x92400e,
                emissiveIntensity: 0.28,
                roughness: 0.45,
                metalness: 0.55
            });
            const veinMat = new THREE.MeshStandardMaterial({
                color: 0xfbbf24,
                emissive: 0xb45309,
                emissiveIntensity: 0.2,
                roughness: 0.4,
                metalness: 0.6
            });

            // Pedra principal irregular
            const main = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 * s, 0), rockMat);
            main.position.y = 0.35 * s;
            main.scale.set(1.15, 0.9, 1.05);
            main.rotation.set(0.3, 0.5, -0.15);
            main.castShadow = true;
            group.add(main);

            // Bloco de minério embutido
            const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 * s, 0), oreMat);
            chunk.position.set(0.12 * s, 0.42 * s, 0.18 * s);
            chunk.scale.set(0.9, 0.75, 1.1);
            chunk.rotation.set(-0.4, 1.1, 0.2);
            chunk.castShadow = true;
            group.add(chunk);

            // Veio fino
            const vein = new THREE.Mesh(
                new THREE.BoxGeometry(0.08 * s, 0.35 * s, 0.06 * s),
                veinMat
            );
            vein.position.set(-0.15 * s, 0.4 * s, 0.05 * s);
            vein.rotation.set(0.5, 0.3, 0.7);
            group.add(vein);

            // Fragmento menor ao lado
            const bit = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 * s, 0), oreMat);
            bit.position.set(-0.28 * s, 0.18 * s, -0.12 * s);
            bit.rotation.set(0.6, -0.4, 0.3);
            group.add(bit);

            // Pedra de apoio
            const support = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18 * s, 0), rockMat);
            support.position.set(0.2 * s, 0.12 * s, -0.2 * s);
            support.scale.set(1, 0.6, 0.9);
            group.add(support);

            return group;
        }

        _initCollectibles() {
            // Mesmos modelos da Vila: cristal, minério (pedra+veios) e erva medicinal
            const minDry = this.cfg.waterLevel + 0.8;
            const isDry = (x, z) => this.getTerrainHeight(x, z) >= minDry;

            // Cristais místicos (modelo detalhado da vila)
            const crystalCoords = [
                [32, -38], [50, -20], [-40, 48], [60, 30], [-60, -35],
                [22, -55], [-28, -48], [75, -25], [-70, 25], [48, 60],
                [-55, 55], [15, 40]
            ];
            crystalCoords.forEach((pt, i) => {
                let [x, z] = pt;
                if (!isDry(x, z)) {
                    for (let t = 0; t < 24 && !isDry(x, z); t++) {
                        x += (Math.random() - 0.5) * 8;
                        z += (Math.random() - 0.5) * 8;
                    }
                }
                if (!isDry(x, z)) return;
                const crystal = this._createCrystal(1.0 + Math.random() * 0.15);
                const gy = this.getTerrainHeight(x, z);
                crystal.position.set(x, gy, z);
                crystal.rotation.y = Math.random() * Math.PI * 2;
                crystal.userData = {
                    id: 'crystal_' + i,
                    type: 'crystal',
                    name: 'Cristal Místico',
                    baseY: gy
                };
                crystal.name = 'crystal_' + i;
                this.scene.add(crystal);
                this.collectibles.push(crystal);
                this._groups.push(crystal);
            });

            // Minérios / pedras com veios (modelo detalhado da vila)
            const oreCoords = [
                [40, -30], [-35, 20], [55, 45], [-50, -20], [20, 55],
                [-20, -60], [70, 10], [-65, 40], [10, -45], [-45, 60]
            ];
            oreCoords.forEach((pt, i) => {
                let [x, z] = pt;
                if (!isDry(x, z)) {
                    for (let t = 0; t < 24 && !isDry(x, z); t++) {
                        x += (Math.random() - 0.5) * 8;
                        z += (Math.random() - 0.5) * 8;
                    }
                }
                if (!isDry(x, z)) return;
                const ore = this._createOre(1.0 + Math.random() * 0.2);
                const gy = this.getTerrainHeight(x, z);
                ore.position.set(x, gy, z);
                ore.rotation.y = Math.random() * Math.PI * 2;
                ore.userData = {
                    id: 'ore_' + i,
                    type: 'ore',
                    name: 'Minério',
                    baseY: gy
                };
                ore.name = 'ore_' + i;
                this.scene.add(ore);
                this.collectibles.push(ore);
                this._groups.push(ore);
            });

            // Ervas medicinais (modelo detalhado da vila)
            const herbCoords = [
                [28, -42], [-30, 35], [45, 20], [-55, -40], [65, -15],
                [-15, 65], [35, 50], [-70, 5], [5, -70], [55, -50],
                [-40, -55], [18, 28]
            ];
            herbCoords.forEach((pt, i) => {
                let [x, z] = pt;
                if (!isDry(x, z)) {
                    for (let t = 0; t < 24 && !isDry(x, z); t++) {
                        x += (Math.random() - 0.5) * 8;
                        z += (Math.random() - 0.5) * 8;
                    }
                }
                if (!isDry(x, z)) return;
                const herb = this._createMedicinalHerb(1.05 + Math.random() * 0.2);
                const gy = this.getTerrainHeight(x, z);
                herb.position.set(x, gy, z);
                herb.rotation.y = Math.random() * Math.PI * 2;
                herb.userData = {
                    id: 'herb_' + i,
                    type: 'herb',
                    name: 'Erva Medicinal',
                    baseY: gy
                };
                herb.name = 'herb_' + i;
                this.scene.add(herb);
                this.collectibles.push(herb);
                this._groups.push(herb);
            });

            // Baús de tesouro detalhados
            const chestPositions = [
                { x: 35, z: -40, id: 'vale_chest_1' },
                { x: -42, z: 28, id: 'vale_chest_2' }
            ];
            for (const pos of chestPositions) {
                const cy = this.getTerrainHeight(pos.x, pos.z);
                const chest = this._createTreasureChest(1.0);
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


        /**
         * Carruagem medieval detalhada (modelo fantasy).
         * @param {boolean} damaged - versão destruída (inclinada, roda faltando, etc.)
         */
        _createFantasyCarriage(damaged) {
            const carriage = new THREE.Group();

            const woodDark = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.88, metalness: 0.05 });
            const woodMid = new THREE.MeshStandardMaterial({ color: 0x5c3a24, roughness: 0.85, metalness: 0.04 });
            const woodLight = new THREE.MeshStandardMaterial({ color: 0x6b4630, roughness: 0.82, metalness: 0.03 });
            const woodPanel = new THREE.MeshStandardMaterial({ color: 0x553822, roughness: 0.9, metalness: 0.04 });
            const woodFloor = new THREE.MeshStandardMaterial({ color: 0x3d2818, roughness: 0.92, metalness: 0.02 });
            const metalDark = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.45, metalness: 0.85 });
            const metalMid = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.4, metalness: 0.9 });
            const metalHighlight = new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.35, metalness: 0.95 });
            const leather = new THREE.MeshStandardMaterial({ color: 0x3a2218, roughness: 0.75, metalness: 0.05 });
            const glassTint = new THREE.MeshStandardMaterial({
                color: 0x8899aa, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.35
            });
            const brokenMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95 });

            const box = (w, h, d, mat, x, y, z, parent, rx, ry, rz) => {
                const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
                m.position.set(x || 0, y || 0, z || 0);
                if (rx) m.rotation.x = rx;
                if (ry) m.rotation.y = ry;
                if (rz) m.rotation.z = rz;
                m.castShadow = true;
                m.receiveShadow = true;
                (parent || carriage).add(m);
                return m;
            };
            const cyl = (rTop, rBot, h, segs, mat, x, y, z, parent, rx, ry, rz) => {
                const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs || 12), mat);
                m.position.set(x || 0, y || 0, z || 0);
                if (rx) m.rotation.x = rx;
                if (ry) m.rotation.y = ry;
                if (rz) m.rotation.z = rz;
                m.castShadow = true;
                (parent || carriage).add(m);
                return m;
            };

            // Chassis
            box(0.18, 0.14, 4.6, woodDark, -0.85, 0.55, 0.1);
            box(0.18, 0.14, 4.6, woodDark, 0.85, 0.55, 0.1);
            box(1.9, 0.12, 0.16, woodMid, 0, 0.52, 1.4);
            box(1.9, 0.12, 0.16, woodMid, 0, 0.52, 0.0);
            box(1.9, 0.12, 0.16, woodMid, 0, 0.52, -1.5);
            box(2.15, 0.08, 2.9, woodFloor, 0, 0.72, 0.15);

            // Cabin
            const cabin = new THREE.Group();
            cabin.position.set(0, 0.76, 0.15);
            carriage.add(cabin);

            box(0.1, 1.55, 2.85, woodMid, -1.05, 0.78, 0, cabin);
            box(0.1, 1.55, 2.85, woodMid, 1.05, 0.78, 0, cabin);
            box(2.1, 1.55, 0.1, woodDark, 0, 0.78, 1.42, cabin);
            box(2.1, 1.55, 0.1, woodDark, 0, 0.78, -1.42, cabin);

            // Side panels
            for (const side of [-1, 1]) {
                if (damaged && side === 1) {
                    // parede direita quebrada
                    box(0.06, 0.9, 0.7, brokenMat, 1.06, 0.7, -0.5, cabin, 0, 0, 0.25);
                    box(0.06, 0.7, 0.55, brokenMat, 1.06, 0.55, 0.6, cabin, 0.3, 0, -0.15);
                    continue;
                }
                const sx = side * 1.06;
                const mats = [woodPanel, woodLight, woodMid];
                for (let i = 0; i < 4; i++) {
                    const z = -1.05 + i * 0.7;
                    box(0.06, 1.25, 0.55, mats[i % 3], sx, 0.75, z, cabin);
                    box(0.04, 1.4, 0.06, woodDark, sx + side * 0.04, 0.72, z - 0.28, cabin);
                }
                box(0.07, 0.08, 2.7, woodDark, sx + side * 0.03, 1.42, 0, cabin);
                box(0.07, 0.08, 2.7, woodDark, sx + side * 0.03, 0.12, 0, cabin);
            }

            for (let i = 0; i < 5; i++) {
                const y = 0.2 + i * 0.28;
                box(2.0, 0.1, 0.05, woodLight, 0, y, 1.48, cabin);
                box(2.0, 0.1, 0.05, woodLight, 0, y, -1.48, cabin);
            }

            // Windows
            const makeWindow = (x, z) => {
                box(0.08, 0.7, 0.55, woodDark, x, 1.05, z, cabin);
                const g = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.58, 0.45), glassTint);
                g.position.set(x + (x > 0 ? 0.03 : -0.03), 1.05, z);
                cabin.add(g);
                box(0.03, 0.58, 0.04, woodMid, x + (x > 0 ? 0.02 : -0.02), 1.05, z, cabin);
                box(0.03, 0.04, 0.45, woodMid, x + (x > 0 ? 0.02 : -0.02), 1.05, z, cabin);
            };
            makeWindow(-1.08, 0.55);
            makeWindow(-1.08, -0.55);
            if (!damaged) {
                makeWindow(1.08, 0.55);
                makeWindow(1.08, -0.55);
            }

            box(0.55, 0.45, 0.06, woodDark, -0.55, 1.25, 1.46, cabin);
            box(0.55, 0.45, 0.06, woodDark, 0.55, 1.25, 1.46, cabin);
            const fg1 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.03), glassTint);
            fg1.position.set(-0.55, 1.25, 1.49); cabin.add(fg1);
            const fg2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.03), glassTint);
            fg2.position.set(0.55, 1.25, 1.49); cabin.add(fg2);

            // Interior
            box(1.9, 0.12, 0.45, woodLight, 0, 0.35, 0.7, cabin);
            box(1.9, 0.12, 0.45, woodLight, 0, 0.35, -0.7, cabin);
            box(1.9, 0.55, 0.08, woodMid, 0, 0.6, 0.95, cabin);
            box(1.9, 0.55, 0.08, woodMid, 0, 0.6, -0.95, cabin);
            box(1.7, 0.08, 0.38, leather, 0, 0.43, 0.7, cabin);
            box(1.7, 0.08, 0.38, leather, 0, 0.43, -0.7, cabin);

            // Roof
            box(2.35, 0.12, 3.1, woodDark, 0, 1.62, 0, cabin);
            box(2.25, 0.1, 3.0, woodMid, 0, 1.72, 0, cabin);
            box(2.05, 0.09, 2.85, woodLight, 0, 1.80, 0, cabin);
            box(1.75, 0.08, 2.65, woodPanel, 0, 1.86, 0, cabin);
            box(0.15, 0.1, 2.5, woodDark, 0, 1.93, 0, cabin);
            for (const s of [-1, 1]) {
                for (const z of [-1.25, 0, 1.25]) {
                    cyl(0.05, 0.05, 1.55, 8, woodDark, s * 1.0, 0.8, z, cabin);
                }
            }
            box(2.4, 0.06, 0.08, woodDark, 0, 1.58, 1.52, cabin);
            box(2.4, 0.06, 0.08, woodDark, 0, 1.58, -1.52, cabin);

            // Door
            const door = new THREE.Group();
            door.position.set(0.35, 0.7, -1.52);
            door.rotation.y = damaged ? -0.85 : -0.35;
            cabin.add(door);
            box(0.72, 1.25, 0.07, woodMid, 0, 0, 0, door);
            box(0.55, 0.45, 0.04, woodLight, 0, 0.28, 0.03, door);
            box(0.55, 0.45, 0.04, woodLight, 0, -0.28, 0.03, door);
            cyl(0.03, 0.03, 0.12, 8, metalMid, 0.28, 0, 0.06, door, Math.PI / 2);

            // Driver platform
            const frontPlatform = new THREE.Group();
            frontPlatform.position.set(0, 0.7, 2.15);
            carriage.add(frontPlatform);
            box(1.9, 0.1, 0.9, woodMid, 0, 0, 0, frontPlatform);
            box(0.08, 0.45, 0.85, woodDark, -0.9, 0.25, 0, frontPlatform);
            box(0.08, 0.45, 0.85, woodDark, 0.9, 0.25, 0, frontPlatform);
            box(1.9, 0.35, 0.08, woodDark, 0, 0.2, 0.42, frontPlatform);
            box(0.7, 0.12, 0.45, woodLight, 0, 0.35, -0.15, frontPlatform);
            box(0.7, 0.4, 0.1, woodMid, 0, 0.55, -0.35, frontPlatform);
            box(0.65, 0.08, 0.4, leather, 0, 0.43, -0.15, frontPlatform);
            box(1.6, 0.06, 0.35, woodDark, 0, -0.15, 0.55, frontPlatform);

            // Horse shafts
            const poleGroup = new THREE.Group();
            poleGroup.position.set(0, 0.55, 2.6);
            if (damaged) poleGroup.rotation.z = 0.2;
            carriage.add(poleGroup);
            box(0.12, 0.1, 3.2, woodDark, 0, 0, 1.4, poleGroup);
            box(0.08, 0.07, 2.8, woodMid, -0.55, -0.05, 1.3, poleGroup);
            box(0.08, 0.07, 2.8, woodMid, 0.55, -0.05, 1.3, poleGroup);
            box(1.3, 0.08, 0.1, woodDark, 0, 0, 2.7, poleGroup);

            // Axles
            cyl(0.07, 0.07, 2.4, 12, woodDark, 0, 0.55, -1.35, carriage, 0, 0, Math.PI / 2);
            cyl(0.07, 0.07, 2.4, 12, woodDark, 0, 0.55, 1.55, carriage, 0, 0, Math.PI / 2);

            // Wheels
            const createWheel = (x, z, tilt) => {
                const wheel = new THREE.Group();
                wheel.position.set(x, 0.55, z);
                if (tilt) {
                    wheel.rotation.z = tilt;
                    wheel.position.y = 0.35;
                }
                const rim = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.09, 8, 24), woodDark);
                rim.rotation.y = Math.PI / 2;
                rim.castShadow = true;
                wheel.add(rim);
                const innerRim = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.05, 6, 20), woodMid);
                innerRim.rotation.y = Math.PI / 2;
                wheel.add(innerRim);
                const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 10), metalMid);
                hub.rotation.z = Math.PI / 2;
                wheel.add(hub);
                for (let i = 0; i < 12; i++) {
                    const angle = (i / 12) * Math.PI * 2;
                    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.05), woodLight);
                    spoke.position.set(0, Math.sin(angle) * 0.32, Math.cos(angle) * 0.32);
                    spoke.rotation.x = -angle;
                    wheel.add(spoke);
                }
                const tire = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 6, 24), metalDark);
                tire.rotation.y = Math.PI / 2;
                wheel.add(tire);
                carriage.add(wheel);
                return wheel;
            };
            // Rodas: versão quebrada SEM a traseira direita (eixo exposto)
            createWheel(-1.2, 1.55, damaged ? 0.35 : 0);
            createWheel(1.2, 1.55, 0);
            createWheel(-1.2, -1.35, 0);
            if (!damaged) {
                createWheel(1.2, -1.35, 0);
            } else {
                // Cubo/eixo onde a roda faltando deveria estar
                const stub = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.08, 0.08, 0.35, 8),
                    metalDark
                );
                stub.rotation.z = Math.PI / 2;
                stub.position.set(1.2, 0.55, -1.35);
                stub.castShadow = true;
                carriage.add(stub);
                const stubCap = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.12, 0.12, 0.08, 8),
                    metalMid
                );
                stubCap.rotation.z = Math.PI / 2;
                stubCap.position.set(1.35, 0.55, -1.35);
                carriage.add(stubCap);

                // Roda caída no chão ao lado
                const loose = createWheel(0, 0, 0);
                loose.position.set(2.2, 0.18, -1.1);
                loose.rotation.set(1.15, 0.4, 0.35);
            }

            // Metal brackets
            for (const s of [-1, 1]) {
                box(0.05, 0.12, 2.6, metalDark, s * 1.1, 0.35, 0, cabin);
                box(0.05, 0.1, 2.4, metalDark, s * 1.1, 1.35, 0, cabin);
            }

            // Lanterns
            for (const lx of [-1.15, 1.15]) {
                const lg = new THREE.Group();
                lg.position.set(lx, 1.9, 1.3);
                box(0.06, 0.06, 0.35, metalDark, 0, 0, 0.1, lg);
                box(0.18, 0.25, 0.18, metalMid, 0, -0.2, 0.25, lg);
                const glass = new THREE.Mesh(
                    new THREE.BoxGeometry(0.14, 0.2, 0.14),
                    new THREE.MeshStandardMaterial({
                        color: 0xffcc66, emissive: 0xaa6622, emissiveIntensity: damaged ? 0.15 : 0.45,
                        transparent: true, opacity: 0.7
                    })
                );
                glass.position.set(0, -0.2, 0.25);
                lg.add(glass);
                cabin.add(lg);
            }

            if (damaged) {
                carriage.rotation.z = 0.12;
                carriage.rotation.x = -0.06;
                const scorched = new THREE.Mesh(
                    new THREE.SphereGeometry(0.4, 8, 6),
                    new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: 0x331100, emissiveIntensity: 0.25, roughness: 1 })
                );
                scorched.position.set(-0.4, 1.2, 0.3);
                scorched.scale.set(1.5, 0.5, 1.2);
                carriage.add(scorched);
            }

            // mats úteis para peças da missão
            carriage.userData._mats = { woodDark, woodMid, woodLight, metalDark, metalMid, ironMat: metalMid };
            return carriage;
        }

        /** Roda solta (coletável da missão). */
        _makeCarriagePartWheel() {
            const w = new THREE.Group();
            const woodDark = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.88 });
            const woodMid = new THREE.MeshStandardMaterial({ color: 0x5c3a24, roughness: 0.85 });
            const metalMid = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: 0.9, roughness: 0.4 });
            const metalDark = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.85, roughness: 0.45 });
            const rim = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.08, 8, 20), woodDark);
            w.add(rim);
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.18, 10), metalMid);
            hub.rotation.x = Math.PI / 2;
            w.add(hub);
            for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2;
                const sp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.05), woodMid);
                sp.rotation.z = a;
                sp.position.set(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0);
                w.add(sp);
            }
            const tire = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.03, 6, 20), metalDark);
            w.add(tire);
            w.rotation.x = 0.55;
            w.rotation.z = 0.25;
            return w;
        }

        /**
         * Carruagem destruída + partes espalhadas (missão do mercador)
         */
        _buildDestroyedCarriage() {
            if (this.carriageQuestDone) {
                this._buildRepairedCarriage();
                return;
            }

            const cx = 10, cz = -8, cy = 1.45;
            const cart = this._createFantasyCarriage(true);
            cart.name = 'destroyed_carriage';
            cart.position.set(cx, cy, cz);
            cart.rotation.y = 0.85;
            this.scene.add(cart);
            this._groups.push(cart);
            this.colliders.push({ x: cx, z: cz, radius: 3.2, type: 'carriage' });

            const mats = cart.userData._mats || {};
            const darkWood = mats.woodDark || new THREE.MeshStandardMaterial({ color: 0x3d2818 });
            const ironMat = mats.metalMid || new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: 0.8 });
            const woodMat = mats.woodMid || new THREE.MeshStandardMaterial({ color: 0x5c3a24 });

            const partDefs = [
                { x: 22, z: 6, type: 'carriage_wheel', label: 'Roda da Carruagem' },
                { x: -8, z: -18, type: 'carriage_axle', label: 'Eixo de Ferro' },
                { x: 16, z: -22, type: 'carriage_chest', label: 'Baú de Carga' }
            ];

            for (const pd of partDefs) {
                const py = this.getTerrainHeight(pd.x, pd.z);
                let mesh;
                if (pd.type === 'carriage_wheel') {
                    mesh = this._makeCarriagePartWheel();
                } else if (pd.type === 'carriage_axle') {
                    mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.6, 8), ironMat);
                    mesh.rotation.z = Math.PI / 2;
                    mesh.rotation.y = Math.random() * 1.5;
                } else {
                    mesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.5, 0.55), darkWood);
                    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.58), woodMat);
                    lid.position.y = 0.3;
                    mesh.add(lid);
                }
                mesh.position.set(pd.x, py + 0.55, pd.z);
                if (pd.type !== 'carriage_wheel') mesh.scale.setScalar(1.12);
                mesh.castShadow = true;
                mesh.userData = {
                    type: 'carriage_part',
                    partType: pd.type,
                    label: pd.label,
                    value: 1,
                    baseY: py + 0.55
                };
                mesh.traverse(obj => {
                    if (obj.isMesh && obj.material) {
                        obj.material = obj.material.clone();
                        obj.material.emissive = new THREE.Color(0xf59e0b);
                        obj.material.emissiveIntensity = 0.28;
                    }
                });

                const marker = new THREE.Group();
                marker.name = `carriage_marker_${pd.type}`;
                const shaft = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.055, 0.055, 0.75, 8),
                    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.95, depthWrite: false })
                );
                shaft.position.y = 0.65;
                marker.add(shaft);
                const arrowHead = new THREE.Mesh(
                    new THREE.ConeGeometry(0.20, 0.42, 8),
                    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.98, depthWrite: false })
                );
                arrowHead.rotation.z = Math.PI;
                arrowHead.position.y = 0.18;
                marker.add(arrowHead);
                marker.position.set(0, 1.65, 0);
                mesh.add(marker);
                mesh.userData.marker = marker;

                this.scene.add(mesh);
                this.collectibles.push(mesh);
            }

            this.carriagePos = { x: cx, z: cz, y: cy };
        }

        setCarriageRepaired() {
            this.carriageQuestDone = true;
            const old = this.scene.getObjectByName('destroyed_carriage');
            if (old) {
                this.scene.remove(old);
                const idx = this._groups.indexOf(old);
                if (idx >= 0) this._groups.splice(idx, 1);
            }
            this.colliders = this.colliders.filter(c => c.type !== 'carriage');
            // Remove partes restantes no mapa
            for (let i = this.collectibles.length - 1; i >= 0; i--) {
                const mesh = this.collectibles[i];
                if (mesh && mesh.userData && mesh.userData.type === 'carriage_part') {
                    this.scene.remove(mesh);
                    this.collectibles.splice(i, 1);
                }
            }
            if (!this.scene.getObjectByName('repaired_carriage')) this._buildRepairedCarriage();
        }

        _buildRepairedCarriage() {
            const cx = 10, cz = -8, cy = 1.45;
            const cart = this._createFantasyCarriage(false);
            cart.name = 'repaired_carriage';
            cart.position.set(cx, cy, cz);
            cart.rotation.y = 0.85;
            this.scene.add(cart);
            this._groups.push(cart);
            this.colliders.push({ x: cx, z: cz, radius: 3.2, type: 'carriage_repaired' });
            this.carriagePos = { x: cx, z: cz, y: cy };
        }

        _setupAtmosphere() {
            if (this.cfg.enableFog) {
                this.scene.fog = new THREE.Fog(0x1a1a2e, 80, 220);
            }

            // Luz ambiente suave
            if (this.scene.children.some(c => c instanceof THREE.AmbientLight)) return;

            const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
            this.scene.add(ambientLight);
        }

        // =====================================================================
        // GERAÇÃO DE TEXTURAS PROCEDURAIS
        // =====================================================================
        _createStoneTexture(size) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext('2d');

            // Base de cor
            ctx.fillStyle = '#666666';
            ctx.fillRect(0, 0, size, size);

            // Ruído de pedra
            const imageData = ctx.getImageData(0, 0, size, size);
            const data = imageData.data;

            for (let i = 0; i < data.length; i += 4) {
                const noise = Math.random() * 60 - 30;
                data[i] += noise;
                data[i + 1] += noise;
                data[i + 2] += noise;
            }

            ctx.putImageData(imageData, 0, 0);

            const texture = new THREE.CanvasTexture(canvas);
            texture.magFilter = THREE.LinearFilter;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            return texture;
        }

        _createWoodTexture(size) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext('2d');

            // Padrão de anéis de madeira
            for (let i = 0; i < size; i++) {
                const intensity = Math.abs(Math.sin(i * 0.02)) * 50;
                ctx.fillStyle = `rgb(${90 + intensity}, ${58 + intensity * 0.7}, ${26 + intensity * 0.5})`;
                ctx.fillRect(0, i, size, 1);
            }

            const texture = new THREE.CanvasTexture(canvas);
            texture.magFilter = THREE.LinearFilter;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            return texture;
        }

        update(time) {
            this._portalTime = time;

            // Árvores (queda após corte)
            if (this._trees && typeof this._trees.update === 'function') {
                // time é em segundos no loop do mapa; dt aproximado
                this._trees.update(0.016);
            }

            // Água animada
            if (this._waterUniforms) {
                this._waterUniforms.time.value = time;
            }

            // Baús — brilho e flutuação
            for (let i = 0; i < this.chests.length; i++) {
                const ch = this.chests[i];
                if (!ch || !ch.userData || ch.userData.opened) continue;
                const ud = ch.userData;
                const base = ud.baseY != null ? ud.baseY : ch.position.y;
                ch.position.y = base + Math.sin(time * 1.6 + i) * 0.04;
                if (ud.glow && ud.glow.material) {
                    ud.glow.material.emissiveIntensity = 0.45 + Math.sin(time * 3 + i) * 0.35;
                    ud.glow.rotation.y = time * 1.2;
                }
                if (ud.lidPivot) {
                    ud.lidPivot.rotation.x = -0.08 + Math.sin(time * 1.4 + i) * 0.04;
                }
            }

            // Cristais e partes da carruagem girando / flutuando
            for (const c of this.collectibles) {
                if (!c.userData) continue;
                if (c.userData.type === 'crystal') {
                    c.rotation.y = time * 0.8;
                    const base = c.userData.baseY != null
                        ? c.userData.baseY
                        : this.getTerrainHeight(c.position.x, c.position.z);
                    c.position.y = base + Math.sin(time * 2.0 + c.position.x * 0.1) * 0.12;
                } else if (c.userData.type === 'carriage_part') {
                    c.rotation.y = time * 0.9;
                    const base = c.userData.baseY != null
                        ? c.userData.baseY
                        : this.getTerrainHeight(c.position.x, c.position.z) + 0.55;
                    c.position.y = base + Math.sin(time * 2.5 + c.position.x) * 0.2;
                }
            }
        }

        /** Coleta item próximo */
        tryCollect(playerPos, radius = 2.2) {
            for (let i = this.collectibles.length - 1; i >= 0; i--) {
                const mesh = this.collectibles[i];
                const dx = mesh.position.x - playerPos.x;
                const dz = mesh.position.z - playerPos.z;
                if (dx * dx + dz * dz < radius * radius) {
                    this.scene.remove(mesh);
                    this.collectibles.splice(i, 1);
                    return mesh.userData || { type: 'crystal', value: 1 };
                }
            }
            return null;
        }

        getBounds() {
            const b = this.cfg.bound;
            return { min: -b, max: b };
        }

        /** Portal removido — retorno pela saída do portão da muralha */
        isOnReturnPortal(x, z) {
            return false;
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
            for (const inst of this._instanced) {
                this.scene.remove(inst);
                disposeMesh(inst);
            }
            this._instanced.length = 0;
            for (const g of this._groups) {
                this.scene.remove(g);
                g.traverse(disposeMesh);
            }
            this._groups.length = 0;
            for (const c of this.collectibles) {
                this.scene.remove(c);
                disposeMesh(c);
            }
            this.collectibles.length = 0;
            this.chests.length = 0;
            this.colliders.length = 0;
            this._built = false;
        }
    }

    global.WorldMap2 = WorldMap2;

})(typeof window !== 'undefined' ? window : globalThis);
