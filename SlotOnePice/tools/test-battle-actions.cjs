/* Exercise actual presentation methods with minimal engine stand-ins. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('C:/ProgramData/cocos/editors/Creator/3.8.8/resources/app.asar.unpacked/node_modules/typescript');
const root = path.resolve(__dirname, '..');
const cc = {
    _decorator: { ccclass: () => C => C, property: () => () => {} },
    Component: class { enabledInHierarchy = true; },
    Color: class { constructor(r, g, b, a = 255) { Object.assign(this, {r, g, b, a}); } },
    Node: class {}, sp: { Skeleton: class {} },
    Vec3: class { constructor(x = 0, y = 0, z = 0) { Object.assign(this, {x, y, z}); } },
};
function load(file, dependencies = {}) {
    const module = {exports: {}};
    const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, experimentalDecorators: true},
    }).outputText;
    new Function('require', 'module', 'exports', code)(name => {
        if (name === 'cc') return cc;
        if (name === 'cc/env') return {PREVIEW: false};
        if (name in dependencies) return dependencies[name];
        throw new Error('Unexpected dependency: ' + name);
    }, module, module.exports);
    return module.exports;
}
const {BattleIdleController} = load('assets/Game/Script/BattleIdleController.ts');
function fighter(name) {
    const data = JSON.parse(fs.readFileSync(path.join(root, `assets/Game/Spine/Battle/${name}/${name}.json`)));
    return {
        node: {name: name + '_BattleSpine'}, calls: [],
        findAnimation(key) {
            if (!data.animations[key]) return null;
            return {duration: Math.max(...Object.values(data.animations[key].bones).flatMap(tracks =>
                Object.values(tracks).flatMap(keys => keys.map(k => k.time))))};
        },
        setAnimation(track, animation, loop) { this.calls.push(['set', track, animation, loop]); },
        addAnimation(track, animation, loop, delay) { this.calls.push(['queue', track, animation, loop, delay]); },
    };
}
for (const hit of [false, true]) {
    const left = fighter('Symbol05'), right = fighter('M1');
    const controller = new BattleIdleController();
    controller.node = {getComponentsInChildren: () => [left, right]};
    controller.playReceiveAttack(right.node.name, hit);
    assert.deepEqual(left.calls, [], 'Do not react on the attacker');
    assert.deepEqual(right.calls, [['set', 0, hit ? 'hit_react' : 'defend_hit', false],
        ['queue', 0, 'battle_idle', true, 0]]);
    assert.equal(right.findAnimation(hit ? 'hit_react' : 'defend_hit').duration, hit ? 1.2 : 3);
    console.log('PASS ' + (hit ? 'damage uses hit reaction' : 'blocked attack uses defense') + ', then queues breathing');
}
const rules = load('assets/SlotModule/SlotRules.ts');
const {SlotGameController} = load('assets/Game/Script/SlotGameController.ts', {
    '../../SlotModule/SlotRules': rules,
    '../../SlotModule/SlotMachine': {SlotMachine: class {}, SlotError: class extends Error {}},
    './BattleHealthBar': {}, './BattleIdleController': {BattleIdleController}, './SlotReelView': {},
    './DefeatParticleFx': {DefeatParticleFx: class {}, PARTICLE_PALETTE: {left: {}, right: {}}},
    './FighterEntranceFx': {FighterEntranceFx: class {}},
});
if (fs.existsSync(path.join(root, 'assets/Game/Spine/Battle/M2/M2.json'))) {
    const m2 = fighter('M2'), symbol03 = fighter('Symbol03');
    const controller = new BattleIdleController();
    controller.node = {getComponentsInChildren: () => [symbol03, m2]};
    controller.playAttack(m2.node.name);
    assert.deepEqual(symbol03.calls, []);
    assert.deepEqual(m2.calls, [['set', 0, 'attack_slash', false], ['queue', 0, 'battle_idle', true, 0]]);
    console.log('PASS M2 attacks with the katana slash and queues breathing');
}
if (fs.existsSync(path.join(root, 'assets/Game/Spine/Battle/M3/M3.json'))) {
    const m3 = fighter('M3'), symbol01 = fighter('Symbol01');
    const controller = new BattleIdleController();
    controller.node = {getComponentsInChildren: () => [symbol01, m3]};
    controller.playAttack(m3.node.name);
    assert.deepEqual(symbol01.calls, []);
    assert.deepEqual(m3.calls, [['set', 0, 'attack_kick', false], ['queue', 0, 'battle_idle', true, 0]]);
    m3.calls = [];
    controller.playDefend(m3.node.name);
    assert.deepEqual(m3.calls, [['set', 0, 'defend_hit', false], ['queue', 0, 'battle_idle', true, 0]]);
    assert.equal(m3.findAnimation('defend_hit').duration, 3);
    console.log('PASS M3 uses a kick, holds leg defense for 3 seconds, then queues breathing');
}
const {SlotMachine} = load('assets/SlotModule/SlotMachine.ts', {'./SlotRules': rules});
async function exchange(attacker, hit, automatic = false) {
    const target = attacker === 'player' ? 'opponent' : 'player';
    const names = {player: 'Symbol05_BattleSpine', opponent: 'M1_BattleSpine'};
    const events = [], left = fighter('Symbol05'), right = fighter('M1');
    const before = {player: 3, opponent: 3}, after = {...before};
    if (hit) after[target]--;
    const result = {id: 1, attacks: [{attacker, target, outcome: hit ? 'hit' : 'blocked'}], healthBefore: before, healthAfter: after,
        counts: {player: 2, opponent: 1}, landedBoard: [[], [], []], board: [[], [], []],
        defeated: [], wins: [], win: 0, tier: 'none',
        nudgeBefore: {M1: 0, M2: 0, M3: 0}, nudgeAfter: {M1: 0, M2: 0, M3: 0}, nudgeGains: [], nudgeTriggered: false, nudgeFeature: null, totalWin: 0,
        lineup: {player: 0, opponent: 0}, fighters: {player: 'Symbol05', opponent: 'M1'}, entered: []};
    const realMachine = automatic ? new SlotMachine(1000, 10, () => hit ? 0.9 : 0.1) : null;
    // 第 1、2 輪沒有共同圖騰，相鄰連線規則下不中獎；也沒有 Scatter，不會聽牌。
    const board = [['Symbol01','Symbol02','Symbol01','Symbol02'],
        ['Symbol03','Symbol04','Symbol03','Symbol04'], ['Symbol01','Symbol02','Symbol03','Symbol04']];
    board[0][0] = rules.FIGHTER_SYMBOL[attacker];
    const controller = new SlotGameController();
    Object.assign(controller, {
        initialized: true,
        machine: realMachine || {beginSpin: () => result, settleSpin() {}, snapshot: () => ({credits: 1000}), bet: 10},
        views: [{spin: async () => true}],
        battleRoot: {getComponentsInChildren: () => [left, right]},
        battle: {playIdle: () => events.push(['idle']), playAttack: name => events.push(['attack', name]),
            playReceiveAttack: (name, didHit) => events.push(['receive', name, didHit])},
        spinButton: {}, spinLabel: {}, winLabel: {}, statusLabel: {},
        showCounts() {}, clearBingo() {}, playBingo() {}, endPrewin() {}, setNudge() {}, applyNudgeGains() {},
        highlights: {clear() {}}, updateCredits() {}, drawCells() {},
        setHealth: health => events.push(['health', {...health}]),
        pause: async seconds => { events.push(['wait', seconds]); return true; },
    });
    await controller.spin(automatic ? board : undefined);
    assert.deepEqual(events[0], ['health', before]);
    assert.deepEqual(events[2], ['attack', names[attacker]]);
    assert.deepEqual(events[3], ['wait', 0.42 / 3]);
    assert.deepEqual(events[4], ['receive', names[target], hit]);
    assert.deepEqual(events[5], ['health', after]);
    assert.equal(events[6][1], hit ? 1.2 / 3 : 3 / 3);
    assert.deepEqual(events[7], ['idle']);
    if (realMachine) {
        const snapshot = realMachine.snapshot();
        assert.equal(snapshot.busy, false); assert.equal(snapshot.last.attacks[0].outcome, hit ? 'hit' : 'blocked');
        assert.deepEqual(snapshot.health, after);
    }
    console.log(`PASS ${automatic ? 'automatic RNG ' : ''}${attacker} -> ${target}: ${hit ? 'hit' : 'guard'}, reaction and HP align with punch impact`);
}
/** 粒子特效本體：變幾格射幾顆、全部在 flightSeconds 同時抵達各自目標格，explode 後轉成炸開。 */
function particleFx() {
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { Object.assign(this, {x, y, z}); }
        clone() { return new Vec3(this.x, this.y, this.z); }
    }
    class Color { constructor(r = 0, g = 0, b = 0, a = 255) { this.set(r, g, b, a); } set(r, g, b, a) { Object.assign(this, {r, g, b, a}); return this; } }
    const module = {exports: {}};
    const code = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/Game/Script/DefeatParticleFx.ts'), 'utf8'),
        {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019}}).outputText;
    new Function('require', 'module', 'exports', code)(() => ({Vec3, Color, Graphics: class {}}), module, module.exports);
    const {DefeatParticleFx, PARTICLE_PALETTE} = module.exports;
    const calls = {clear: 0, circle: 0};
    const graphics = {clear() { calls.clear++; }, circle() { calls.circle++; }, fill() {}, stroke() {}};
    const fx = new DefeatParticleFx(graphics);
    const targets = [new Vec3(-162, 243), new Vec3(0, 243), new Vec3(162, 243)];
    fx.launch(new Vec3(130, 500), targets, 1, PARTICLE_PALETTE.right, 0.7);
    assert.equal(fx.flights.length, 3, 'one particle per transformed cell');
    for (let t = 0; t < 0.7 - 1e-9; t += 0.05) fx.update(0.05);
    fx.flights.forEach((flight, i) => {
        assert.ok(Math.abs(flight.trail[0].x - targets[i].x) < 1e-6 && Math.abs(flight.trail[0].y - targets[i].y) < 1e-6,
            'every particle reaches its target cell at the same moment');
    });
    assert.ok(PARTICLE_PALETTE.left.glow.r > PARTICLE_PALETTE.left.glow.b, 'left fighter particles are red');
    assert.ok(PARTICLE_PALETTE.right.glow.b > PARTICLE_PALETTE.right.glow.r, 'right fighter particles are blue');
    fx.explode();
    assert.equal(fx.flights.length, 0);
    assert.equal(fx.bursts.filter(burst => burst.scale === 1).length, 3, 'each particle explodes at its cell');
    for (let t = 0; t < 1; t += 0.05) fx.update(0.05);
    assert.equal(fx.active, false, 'bursts finish and the layer clears');
    console.log('PASS defeat particles: one per cell, synchronized arrival, red left / blue right, burst then clear');
}
/** 擊敗流程：淡出 → 射出粒子 → 飛行等待 → 同一刻炸開並變牌（中間沒有其他等待）。 */
async function defeatFlow(auto = false) {
    const events = [];
    const transformations = [0, 1, 2].map(reel => ({reel, row: 1, from: 'M1', to: 'WILD', fighter: 'opponent'}));
    const result = {id: 1, attacks: [{attacker: 'player', target: 'opponent', outcome: 'hit'}],
        healthBefore: {player: 3, opponent: 1}, healthAfter: {player: 3, opponent: 0},
        counts: {player: 4, opponent: 3}, landedBoard: [[], [], []], board: [['WILD'], ['WILD'], ['WILD']],
        defeated: ['opponent'], transformations, wins: [], win: 0, tier: 'none',
        nudgeBefore: {M1: 0, M2: 0, M3: 0}, nudgeAfter: {M1: 0, M2: 0, M3: 0}, nudgeGains: [], nudgeTriggered: false, nudgeFeature: null, totalWin: 0,
        lineup: {player: 0, opponent: 0}, fighters: {player: 'Symbol05', opponent: 'M1'}, entered: []};
    const controller = new SlotGameController();
    Object.assign(controller, {
        initialized: true, autoActive: auto, autoLeft: auto ? 5 : 0,
        machine: {beginSpin: () => result, settleSpin() {}, snapshot: () => ({credits: 1000}), bet: 10},
        views: [0, 1, 2].map(reel => ({spin: async () => true, setSymbols: () => events.push(['swap', reel])})),
        battleRoot: {getComponentsInChildren: () => [fighter('Symbol05'), fighter('M1')]},
        battle: {playIdle() {}, playAttack() {}, playReceiveAttack() {}},
        spinButton: {}, spinLabel: {}, winLabel: {}, statusLabel: {},
        showCounts() {}, clearBingo() {}, playBingo() {}, endPrewin() {}, setNudge() {}, applyNudgeGains() {},
        highlights: {clear() {}}, updateCredits() {}, drawCells() {},
        setHealth: (health, applyOpacity = true) => events.push(['health', health.opponent, applyOpacity]),
        fadeFighter: (who, to, seconds) => events.push(['fade', who, to, seconds]),
        launchDefeatParticles: r => events.push(['launch', r.transformations.length]),
        defeatFx: {explode: () => events.push(['explode'])},
        pause: async seconds => { events.push(['wait', seconds]); return true; },
    });
    await controller.spin();
    assert.deepEqual(events.find(e => e[0] === 'health' && e[1] === 0), ['health', 0, false], 'HP 0 does not snap opacity at impact');
    const start = events.findIndex(e => e[0] === 'fade');
    assert.deepEqual(events[start], ['fade', 'opponent', 95, 0.6]);
    assert.deepEqual(events.slice(start + 1, start + 8), [['wait', 0.12], ['launch', 3], ['wait', 0.7], ['explode'],
        ['swap', 0], ['swap', 1], ['swap', 2]], 'particles launch during the fade; explode and swap together on arrival');
    console.log(`PASS defeat flow${auto ? ' (auto spin, not skipped)' : ''}: fade, launch one particle per cell, explode and transform at the same moment`);
}
/** 自動轉：手數倒數、用完停止、觸發 NUDGE 停止、點數不足停止、中途手動停止後目前這手照常結束、長按判定。 */
async function autoSpinFlow() {
    const make = ({credits = 1000, nudgeAt = -1, onSpin} = {}) => {
        const controller = new SlotGameController();
        const state = {spins: 0, captions: [], credits, gaps: []};
        Object.assign(controller, {
            initialized: true,
            machine: {snapshot: () => ({credits: state.credits}), bet: 10},
            spinButton: {}, statusLabel: {string: ''}, autoMenu: {active: false},
            spinLabel: {set string(value) { state.captions.push(value); }, get string() { return state.captions[state.captions.length - 1]; }},
            pause: async seconds => { state.gaps.push(seconds); return true; },
            spin: async () => {
                state.spins++; state.credits -= 10;
                if (onSpin) onSpin(controller, state);
                // 偶數手一般中獎、奇數手沒中獎，第 5 手擊敗（完整演出），用來檢查三種間隔。
                return {nudgeTriggered: state.spins === nudgeAt, win: state.spins % 2 === 0 || state.spins === 5 ? 20 : 0,
                    defeated: state.spins === 5 ? ['opponent'] : [], tier: 'none'};
            },
        });
        return {controller, state};
    };
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    let {controller, state} = make();
    controller.openAutoMenu();
    assert.equal(controller.autoMenu.active, true, 'long press opens the menu while idle');
    controller.startAutoSpin(20);
    assert.equal(controller.autoMenu.active, false, 'choosing an option closes the menu');
    await settle();
    assert.equal(state.spins, 20, '20 option spins exactly 20 rounds');
    assert.deepEqual(state.gaps.slice(0, 5), [0.25, 1.0, 0.25, 1.0, 0.25],
        'gap is 0.25 s after a losing round, 1.0 s after a normal win, 0.25 s after a full defeat show');
    assert.equal(state.gaps.length, 19, 'no gap after the last round');
    assert.equal(controller.autoActive, false);
    assert.equal(state.captions[0], '停止\n剩 19 手');
    assert.ok(state.captions.includes('停止\n最後一手'));
    assert.equal(controller.statusLabel.string, '自動轉完成');
    assert.equal(state.captions[state.captions.length - 1], 'SPIN', 'button returns to SPIN when finished');

    ({controller, state} = make({nudgeAt: 7}));
    controller.startAutoSpin(Infinity);
    await settle();
    assert.equal(state.spins, 7, 'infinite auto stops when NUDGE triggers');
    assert.equal(state.captions[0], '停止\n無限');

    ({controller, state} = make({credits: 35}));
    controller.startAutoSpin(50);
    await settle();
    assert.equal(state.spins, 3, 'auto stops before a round it cannot afford');
    assert.equal(controller.statusLabel.string, '試玩點數不足，自動轉已停止');

    ({controller, state} = make({onSpin: (c, s) => { if (s.spins === 4) c.onSpinTouchEnd(); }}));
    controller.startAutoSpin(50);
    await settle();
    assert.equal(state.spins, 4, 'tapping STOP during round 4 finishes that round and spins no more');
    assert.equal(controller.autoActive, false);

    // 長按：按住 0.5 秒（實際時間）才彈選單，放開不開轉；短按＝開轉。
    ({controller, state} = make());
    Object.assign(controller, {views: [], waiters: [], speed: 4, updateBingo() {}, updatePrewin() {}, updateNudgePulses() {}, updateFades() {}});
    controller.onSpinTouchStart();
    controller.update(0.3);
    assert.equal(controller.autoMenu.active, false, 'not yet a long press (preview speed does not shorten it)');
    controller.update(0.25);
    assert.equal(controller.autoMenu.active, true, 'held 0.55 s opens the menu');
    controller.onSpinTouchEnd();
    assert.equal(state.spins, 0, 'releasing after a long press does not spin');
    controller.autoMenu.active = false;
    controller.onSpinTouchStart();
    controller.update(0.1);
    controller.onSpinTouchEnd();
    assert.equal(state.spins, 1, 'short tap spins once');
    console.log('PASS auto spin: 20/50/infinite countdown, stops on finish, NUDGE, low credits and STOP tap; long press opens menu');
}
/** 自動轉快速收尾：停輪後立即換最終盤面、播 Bingo 並結算，攻防動作在背景播，不擋結算。 */
async function quickRoundFlow() {
    const events = [];
    const result = {id: 7, attacks: [{attacker: 'player', target: 'opponent', outcome: 'hit'}],
        healthBefore: {player: 3, opponent: 3}, healthAfter: {player: 3, opponent: 2},
        counts: {player: 4, opponent: 3}, landedBoard: [[], [], []], board: [[], [], []],
        defeated: [], transformations: [], wins: [{kind: 'line', symbol: 'Symbol01', ways: 1, cells: [{reel: 0, row: 0}]}],
        win: 20, tier: 'none', nudgeBefore: {M1: 0, M2: 0, M3: 0}, nudgeAfter: {M1: 0, M2: 0, M3: 0},
        nudgeGains: [], nudgeTriggered: false, nudgeFeature: null, totalWin: 20,
        lineup: {player: 0, opponent: 0}, fighters: {player: 'Symbol05', opponent: 'M1'}, entered: []};
    const controller = new SlotGameController();
    let release;
    Object.assign(controller, {
        initialized: true, autoActive: true, autoLeft: 5,
        machine: {beginSpin: () => result, settleSpin: id => events.push(['settle', id]), snapshot: () => ({credits: 1000}), bet: 10},
        views: [0, 1, 2].map(reel => ({spin: async () => true, setSymbols: () => events.push(['swap', reel])})),
        battleRoot: {getComponentsInChildren: () => [fighter('Symbol05'), fighter('M1')]},
        battle: {playIdle() {}, playAttack: () => events.push(['attack']), playReceiveAttack: () => events.push(['receive'])},
        spinButton: {}, spinLabel: {}, winLabel: {}, statusLabel: {},
        showCounts() {}, clearBingo() {}, endPrewin() {}, setNudge() {}, updateCredits() {}, drawCells() {},
        playBingo: () => events.push(['bingo']), applyNudgeGains: gains => events.push(['nudge', gains.length]),
        highlights: {clear() {}}, setHealth() {}, fadeFighter: () => events.push(['fade']),
        // 背景攻防的等待：先卡住，確認結算不需要等它。
        pause: seconds => { events.push(['wait', seconds]); return new Promise(resolve => { release = resolve; }); },
    });
    const returned = await controller.spin();
    assert.equal(returned, result);
    const settleAt = events.findIndex(e => e[0] === 'settle');
    assert.ok(settleAt >= 0, 'round settles right after the reels stop');
    assert.deepEqual(events.slice(0, settleAt).map(e => e[0]), ['bingo', 'attack', 'wait'],
        'bingo starts at once; attack starts in background');
    assert.equal(events.filter(e => e[0] === 'receive').length, 0, 'settlement did not wait for the hit reaction');
    assert.equal(controller.busy, false);
    release(false); // 模擬下一手已開轉：背景演出中止，不再播受擊或淡出
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(events.filter(e => e[0] === 'receive').length, 0);
    // 擊敗與大獎不能走快速收尾。
    assert.equal(controller.isQuickRound({...result, defeated: ['opponent']}), false, 'defeat particles are never skipped');
    for (const tier of ['big', 'mega', 'super']) assert.equal(controller.isQuickRound({...result, tier}), false, `${tier} win plays fully`);
    assert.equal(controller.isQuickRound({...result, nudgeTriggered: true}), false);
    assert.equal(controller.isQuickRound({...result, win: 0, wins: []}), true);
    console.log('PASS auto quick round: no-win / normal win settle at reel stop; defeat particles, big wins and NUDGE play fully');
}
/** 大獎彈窗：彈出 0.5 秒（放大衝過頭再縮回 1）→ 跑分 5 秒 → 停 1 秒 → 縮小消失 0.5 秒；點擊可跳分、可提早消失。 */
async function awardTimeline() {
    const run = async ({skipAt = -1, skipHoldAt = -1} = {}) => {
        const controller = new SlotGameController();
        const card = {scale: null, setScale(x) { this.scale = x; }};
        Object.assign(controller, {
            epoch: 1, award: {active: false, setSiblingIndex() {}}, awardCard: card, awardOpacity: {opacity: 255},
            awardImage: {}, awardTitle: {string: ''}, awardAmount: {string: ''}, winLabel: {string: 'WIN  0'},
            foregroundEffectsRoot: {children: []}, m1Frame: 1, m2Frame: 2, m3Frame: 3,
        });
        const result = {tier: 'mega', win: 1600};
        let finished = null;
        controller.playAward(result, 1).then(ok => { finished = ok; });
        const samples = {};
        let t = 0, maxScale = 0;
        const dt = 1 / 60;
        while (finished === null && t < 20) {
            if (skipAt >= 0 && Math.abs(t - skipAt) < dt / 2) controller.awardSkipped = true;
            if (skipHoldAt >= 0 && Math.abs(t - skipHoldAt) < dt / 2) controller.awardSkipped = true;
            controller.updateTweens(dt);
            t += dt;
            await null; await null;
            maxScale = Math.max(maxScale, card.scale);
            for (const mark of [0.25, 0.51, 3, 5.45, 6.2]) if (Math.abs(t - mark) < dt / 2) samples[mark] = {scale: card.scale, amount: controller.awardAmount.string, win: controller.winLabel.string, opacity: controller.awardOpacity.opacity};
        }
        return {t, finished, samples, maxScale, controller, card};
    };
    const full = await run();
    assert.equal(full.finished, true);
    assert.ok(Math.abs(full.t - 7) < 0.05, `full show is 0.5 + 5 + 1 + 0.5 = 7 s (got ${full.t.toFixed(2)})`);
    assert.ok(full.maxScale > 1.1 && full.maxScale <= 1.15 + 1e-9, 'pop overshoots to about 1.15');
    assert.equal(full.samples[0.51].scale, 1, 'settles at scale 1 after 0.5 s');
    assert.ok(Number(full.samples[3].amount.replace(/,/g, '')) > 0 && Number(full.samples[3].amount.replace(/,/g, '')) < 1600, 'still counting at 3 s');
    assert.ok(Number(full.samples[5.45].amount.replace(/,/g, '')) < 1600, 'count not finished just before 5.5 s');
    assert.equal(full.samples[6.2].amount, (1600).toLocaleString(), 'final amount shown during the 1 s hold');
    assert.equal(full.samples[0.25].win, 'WIN  0', 'down-bar WIN stays 0 during the pop-in');
    for (const mark of [3, 5.45, 6.2]) assert.equal(full.samples[mark].win, `WIN  ${full.samples[mark].amount}`, `down-bar WIN counts with the popup at ${mark} s`);
    assert.equal(full.controller.award.active, false, 'popup hidden after shrinking out');
    assert.equal(full.card.scale, 1, 'card scale restored for next time');
    const skipCount = await run({skipAt: 1});
    assert.ok(Math.abs(skipCount.t - 2.5) < 0.05, `tap during count jumps to final, then 1 s hold + 0.5 s out (got ${skipCount.t.toFixed(2)})`);
    assert.equal(skipCount.controller.winLabel.string, `WIN  ${(1600).toLocaleString()}`, 'skip also jumps down-bar WIN to the final amount');
    const skipHold = await run({skipHoldAt: 5.8});
    assert.ok(Math.abs(skipHold.t - 6.3) < 0.05, `tap during hold starts the 0.5 s out at once (got ${skipHold.t.toFixed(2)})`);
    console.log('PASS award popup: pop-in 0.5 s, count-up 5 s, hold 1 s, shrink-out 0.5 s; tap skips count / hold; down-bar WIN counts in sync');
}
/** 登場特效：時間軸、角色彈出倍率（以基準縮放為準）、前後兩層都有畫、結束或 clear 後縮放還原。 */
function entranceFxTimeline() {
    const fxCc = {...cc, Color: class { set(r, g, b, a) { Object.assign(this, {r, g, b, a}); } }, UITransform: class {}};
    const module = {exports: {}};
    const code = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/Game/Script/FighterEntranceFx.ts'), 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019},
    }).outputText;
    new Function('require', 'module', 'exports', code)(name => name === 'cc' ? fxCc : {}, module, module.exports);
    const {FighterEntranceFx, ENTRANCE_SECONDS} = module.exports;
    const graphics = () => ({ops: 0, clear() { this.drawn = 0; }, rect() { this.drawn++; }, circle() { this.drawn++; },
        ellipse() { this.drawn++; }, fill() {}, stroke() {}, drawn: 0});
    const back = graphics(), front = graphics();
    const space = {convertToNodeSpaceAR: p => ({x: p.x, y: p.y})};
    const body = {isValid: true, worldPosition: {x: 130, y: -170}, getComponent: () => ({height: 280}),
        scale: {x: -1, y: 1, z: 1, clone() { return {x: this.x, y: this.y, z: this.z}; }},
        setScale(x, y, z) { if (typeof x === 'object') ({x, y, z} = x); this.scale.x = x; this.scale.y = y; this.scale.z = z; }};
    const fx = new FighterEntranceFx(back, front, space);
    const palette = {glow: {r: 64, g: 150, b: 255}, core: {r: 218, g: 238, b: 255}};
    fx.play(body, palette);
    assert.ok(Math.abs(body.scale.y - 0.6) < 1e-9 && Math.abs(body.scale.x + 0.6) < 1e-9, 'pop starts at 0.6 of the base scale (mirroring kept)');
    let peak = 0, t = 0;
    const dt = 1 / 60;
    while (fx.active && t < 3) {
        fx.update(dt); t += dt;
        peak = Math.max(peak, body.scale.y);
        if (Math.abs(t - 0.1) < dt / 2) assert.ok(back.drawn > 0 && front.drawn > 0, 'draws behind and in front of the fighter');
    }
    assert.ok(Math.abs(t - ENTRANCE_SECONDS) < 0.05, `effect lasts ${ENTRANCE_SECONDS} s (got ${t.toFixed(2)})`);
    assert.ok(peak > 1.05 && peak <= 1.08 + 1e-9, 'pop overshoots to about 1.08');
    assert.deepEqual([body.scale.x, body.scale.y], [-1, 1], 'settles back to the base scale');
    fx.play(body, palette); fx.update(0.1);
    fx.clear();
    assert.deepEqual([body.scale.x, body.scale.y], [-1, 1], 'clear restores the base scale at once');
    assert.equal(fx.active, false);
    console.log('PASS entrance fx: 0.9 s pillar / ring / flash / sparks, fighter pops 0.6 -> 1.08 -> 1, clear restores scale');
}
/** 角色輪替：被擊敗的一方在下一手開轉時，同一個 Spine 節點換成下一個角色並淡入，名稱與徽章跟著換。 */
function rosterSwap() {
    const make = (symbol) => {
        const transform = {
            contentSize: {width: 280, height: 280, clone() { return {width: this.width, height: this.height}; }},
            anchorPoint: {x: 0.5, y: 0, clone() { return {x: this.x, y: this.y}; }},
            setContentSize(size) { this.contentSize.width = size.width; this.contentSize.height = size.height; },
            setAnchorPoint(anchor) { this.anchorPoint.x = anchor.x; this.anchorPoint.y = anchor.y; },
        };
        const opacity = {opacity: 255, isValid: true};
        return {
            data: symbol + 'Data', calls: [], transform, opacity,
            node: {name: symbol + '_BattleSpine', getComponent: () => transform},
            getComponent: () => opacity, addComponent: () => opacity,
            // 模擬引擎：換 SkeletonData 會把 UITransform 改成骨架邊界。
            set skeletonData(value) { this.data = value; transform.setContentSize({width: 512, height: 400}); transform.setAnchorPoint({x: 0.3, y: 0.1}); },
            get skeletonData() { return this.data; },
            setAnimation(track, name, loop) { this.calls.push([name, loop]); },
        };
    };
    const left = make('Symbol05'), right = make('M1');
    const controller = new SlotGameController();
    const entrances = [];
    Object.assign(controller, {
        entranceFx: {play: (body, palette) => entrances.push([body.name, palette])},
        battleRoot: {getComponentsInChildren: () => [left, right]},
        fighterSpines: {Symbol05: 'Symbol05Data', Symbol03: 'Symbol03Data', Symbol01: 'Symbol01Data', M1: 'M1Data', M2: 'M2Data', M3: 'M3Data'},
        fades: [],
    });
    controller.presentFighters({player: 'Symbol05', opponent: 'M2'}, true);
    assert.equal(right.node.name, 'M2_BattleSpine');
    assert.equal(right.data, 'M2Data');
    assert.deepEqual(right.calls, [['battle_idle', true]]);
    assert.deepEqual([right.transform.contentSize.width, right.transform.contentSize.height, right.transform.anchorPoint.x, right.transform.anchorPoint.y],
        [280, 280, 0.5, 0], 'scene size and anchor are kept after swapping SkeletonData');
    assert.equal(right.opacity.opacity, 0, 'new fighter starts transparent');
    assert.deepEqual(entrances.map(e => e[0]), ['M2_BattleSpine'], 'entrance effect plays on the new fighter only');
    controller.updateFades(0.2);
    assert.ok(right.opacity.opacity > 100 && right.opacity.opacity < 160, 'fades in over 0.4 s');
    controller.updateFades(0.2);
    assert.equal(right.opacity.opacity, 255);
    assert.deepEqual(left.calls, [], 'unchanged side is untouched');
    assert.equal(controller.spineName('opponent'), 'M2_BattleSpine');
    assert.equal(controller.fighterName('opponent'), 'M2');
    assert.equal(controller.fighterSkeleton('opponent'), right);
    // 還原（例如取消後回到已結算狀態）不淡入。
    controller.presentFighters({player: 'Symbol03', opponent: 'M1'}, false);
    assert.equal(left.node.name, 'Symbol03_BattleSpine');
    assert.equal(left.opacity.opacity, 255);
    assert.equal(right.data, 'M1Data');
    assert.equal(entrances.length, 1, 'restoring after a cancel does not replay the entrance effect');
    // 徽章圖示跟著目前角色。
    const icon = {spriteFrame: null};
    Object.assign(controller, {frames: {Symbol03: 'f03', M1: 'fM1'},
        countBadges: {player: {node: {}, label: {}, icon}, opponent: {node: {}, label: {}, icon: {}}}});
    controller.showCounts({player: 2, opponent: 1});
    assert.equal(icon.spriteFrame, 'f03');
    console.log('PASS roster swap: defeated side switches Spine on the same node, keeps scene size, fades in, renames for actions and badge');
}
(async () => {
    entranceFxTimeline();
    rosterSwap();
    await awardTimeline();
    await autoSpinFlow();
    await quickRoundFlow();
    for (const attacker of ['player', 'opponent']) for (const hit of [false, true]) await exchange(attacker, hit);
    for (const attacker of ['player', 'opponent']) for (const hit of [false, true]) await exchange(attacker, hit, true);
    particleFx();
    await defeatFlow();
    await defeatFlow(true);
})().catch(error => { console.error(error); process.exitCode = 1; });
