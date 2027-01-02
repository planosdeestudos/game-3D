/**
 * chest_interior.js — Interior visível dos baús.
 *
 * Os corpos dos baús são blocos sólidos; ao abrir a tampa só se via a face de cima.
 * Este módulo escava visualmente o compartimento: fundo escuro, paredes internas
 * e algumas moedas de ouro, todos acima do topo do corpo (a tampa fecha por cima).
 *
 * Uso: ChestInterior.add(grupoDoBau, { w, d, topY, s })
 *   w, d  = largura e profundidade externas do corpo
 *   topY  = altura do topo do corpo (onde a tampa pivota)
 *   s     = escala do baú
 */
(function (global) {
    'use strict';

    function add(group, opts) {
        const w = opts.w, d = opts.d, topY = opts.topY, s = opts.s || 1;
        const t = 0.07 * s;               // espessura das paredes internas
        const wallH = 0.18 * s;           // não ultrapassa a tampa quando fechada
        const y0 = topY + 0.004 * s;      // fundo logo acima do topo do corpo

        const inner = new THREE.MeshStandardMaterial({ color: 0x1e0f07, roughness: 1, metalness: 0 });
        const wallMat = new THREE.MeshStandardMaterial({ color: 0x3b2414, roughness: 0.95, metalness: 0 });

        // Fundo do compartimento (escuro, dentro das paredes)
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(w - 2 * t, d - 2 * t), inner);
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(0, y0, 0);
        floor.receiveShadow = true;
        group.add(floor);

        // Paredes internas (quatro lados, encostadas na borda do corpo)
        const addWall = (gw, gd, x, z) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(gw, wallH, gd), wallMat);
            m.position.set(x, y0 + wallH / 2, z);
            m.castShadow = true;
            group.add(m);
        };
        addWall(w, t, 0, d / 2 - t / 2);
        addWall(w, t, 0, -d / 2 + t / 2);
        addWall(t, d - 2 * t, w / 2 - t / 2, 0);
        addWall(t, d - 2 * t, -w / 2 + t / 2, 0);

        // Moedas de ouro: montinho com relevo (textura gravada), tamanhos e inclinações variados
        const coinTex = (() => {
            const c = document.createElement('canvas'); c.width = c.height = 128;
            const g = c.getContext('2d');
            const grd = g.createRadialGradient(54, 50, 8, 64, 64, 64);
            grd.addColorStop(0, '#ffe58a'); grd.addColorStop(0.6, '#d49a1c'); grd.addColorStop(1, '#8a5a0a');
            g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
            g.strokeStyle = 'rgba(120,70,5,0.9)'; g.lineWidth = 7;
            g.beginPath(); g.arc(64, 64, 55, 0, Math.PI * 2); g.stroke();
            g.strokeStyle = 'rgba(255,240,180,0.55)'; g.lineWidth = 2;
            g.beginPath(); g.arc(64, 64, 47, 0, Math.PI * 2); g.stroke();
            g.fillStyle = 'rgba(150,90,10,0.7)';
            g.beginPath(); g.arc(64, 64, 20, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgba(255,230,150,0.8)';
            g.beginPath(); g.arc(60, 58, 7, 0, Math.PI * 2); g.fill();
            return new THREE.CanvasTexture(c);
        })();
        const coinMat = new THREE.MeshStandardMaterial({ map: coinTex, color: 0xffffff, roughness: 0.3, metalness: 0.55, emissive: 0x2a1a00, emissiveIntensity: 0.25 });
        const coinEdge = new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.35, metalness: 0.6 });
        const rnd = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
        const N = 44;
        const maxR = Math.min(w, d) * 0.36;
        for (let i = 0; i < N; i++) {
            // Distribuição em espiral (ouro-ângulo): moedas mais no centro formam o montinho
            const f = (i + 0.5) / N;
            const rr = Math.sqrt(f) * maxR * (0.85 + rnd(i, 1) * 0.15);
            const ang = i * 2.39996 + rnd(i, 2) * 0.4;
            const cr = (0.055 + rnd(i, 3) * 0.03) * s;      // raio da moeda
            const th = 0.012 * s;                           // espessura
            const layer = Math.floor((1 - Math.min(1, rr / maxR)) * 3) + Math.floor(rnd(i, 4) * 2); // camadas: centro mais alto
            const y = y0 + (0.008 + layer * 0.022) * s + th / 2;
            const tilt = (rnd(i, 5) - 0.5) * 0.35;
            const tiltZ = (rnd(i, 6) - 0.5) * 0.35;
            const geo = new THREE.CylinderGeometry(cr, cr, th, 16);
            const coin = new THREE.Mesh(geo, [coinEdge, coinMat, coinMat]);
            coin.position.set(Math.cos(ang) * rr, y, Math.sin(ang) * rr);
            coin.rotation.set(tilt, rnd(i, 7) * Math.PI * 2, tiltZ);
            coin.castShadow = true;
            group.add(coin);
        }
    }

    global.ChestInterior = { add };
})(typeof window !== 'undefined' ? window : globalThis);
