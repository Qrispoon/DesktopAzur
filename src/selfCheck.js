function attachSelfCheck({
  app,
  petWindow,
  store,
  voiceService,
  supplyService,
  broadcastState,
  applyPetWindowScale,
  getHydratedState,
}) {
  const consoleErrors = [];
  petWindow.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 2 && !msg.includes('Insecure Content-Security-Policy')) {
      consoleErrors.push(msg);
    }
  });

  petWindow.webContents.on('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, 1500));
    const initialReport = await petWindow.webContents.executeJavaScript(`(() => {
      const b = window.__debugRenderer?.getBounds?.();
      const cx = b ? b.x + b.width / 2 : -1;
      const cy = b ? b.y + b.height / 2 : -1;
      const chibiHitTest = b ? !!window.__debugRenderer?.hitTest?.(cx, cy) : false;
      const bubble = document.getElementById('bubble');
      const bubbleTop = bubble ? parseFloat(bubble.style.top || '0') : 0;
      const bubbleNearChibi = !!(b && bubble && !bubble.classList.contains('hidden') && bubbleTop > 200 && bubbleTop < b.y + 20);
      return {
        pixi: !!window.PIXI,
        cubismCore: !!window.Live2DCubismCore,
        live2d: !!window.PIXI?.live2d?.Live2DModel,
        spine: !!window.PIXI?.spine?.Spine,
        manager: !!window.RendererManager,
        initialMode: window.__debugRenderer?.mode || '',
        chibiBounds: b,
        chibiHitTest,
        hitZonesCount: (window.__debugRenderer?.getHitZonesOverlay?.() || []).length,
        bubbleTop,
        bubbleNearChibi,
        shipName: document.getElementById('bubble-ship-name')?.textContent || '',
        hasEngineBadge: !!document.getElementById('engine-badge'),
        hasZoneBadge: !!document.getElementById('zone-badge'),
      };
    })()`);

    // 切换为 full 模式并载入爱宕 Live2D，验证 idle 与互斥手臂透明度
    const cur = store.load();
    cur.window.displayMode = 'full';
    const atagoIdx = cur.secretaries.findIndex((s) => s.shipId === 'atago');
    if (atagoIdx >= 0) cur.activeSecretaryIndex = atagoIdx;
    store.save(cur);
    broadcastState();
    await new Promise((r) => setTimeout(r, 1800));

    const l2dReport = await petWindow.webContents.executeJavaScript(`(() => {
      const ad = window.__debugRenderer?.adapter;
      const b = ad?.getBounds?.();
      const firstDrawable = ad?.model?.internalModel?.getDrawableIDs?.()?.[0] || '';
      const dRect = firstDrawable ? ad?.getDrawableScreenRect?.(firstDrawable) : null;
      return {
        mode: window.__debugRenderer?.mode || '',
        idleGroup: ad?.idleGroup || '',
        part28: ad?.getPartOpacity?.('Part28'),
        part35: ad?.getPartOpacity?.('Part35'),
        part24: ad?.getPartOpacity?.('Part24'),
        part27: ad?.getPartOpacity?.('Part27'),
        modelBounds: b,
        sampleDrawable: firstDrawable,
        sampleDrawableRect: dRect,
        drawableInsideBounds: !!(b && dRect && dRect.x >= b.x - 10 && dRect.y >= b.y - 10 && dRect.width > 1),
      };
    })()`);

    // 验证动态缩放扩展窗口大小并复位
    const boundsBefore = petWindow.getBounds();
    const scaledBounds = applyPetWindowScale(1.6);
    await new Promise((r) => setTimeout(r, 150));
    const boundsAfter = petWindow.getBounds();
    applyPetWindowScale(1.0);
    await new Promise((r) => setTimeout(r, 120));
    const boundsRestored = petWindow.getBounds();
    const scaleResizeReport = {
      before: { w: boundsBefore.width, h: boundsBefore.height },
      scaled: { w: boundsAfter.width, h: boundsAfter.height },
      restored: { w: boundsRestored.width, h: boundsRestored.height },
      grew: boundsAfter.width > boundsBefore.width && boundsAfter.height > boundsBefore.height,
      requested: scaledBounds ? { w: scaledBounds.width, h: scaledBounds.height } : null,
    };

    // 恢复默认 chibi 模式
    cur.window.displayMode = 'chibi';
    cur.activeSecretaryIndex = 0;
    store.save(cur);

    const st = getHydratedState();
    const nagato = st.ships.find((s) => s.id === 'nagato');
    const atago = st.ships.find((s) => s.id === 'atago');
    const hasAtlasCover = st.ships.some((sh) =>
      sh.skins.some(
        (sk) =>
          sk.previewRel &&
          (sk.previewRel.includes('changmen_6.png') || sk.previewRel.includes('texture_00.png'))
      )
    );

    let voiceCheck = { ok: false };
    let cnVoiceCheck = { ok: false };
    let siriusSearch = {};
    let shinanoCheck = {};
    let jianwuCheck = {};
    let l2dDedupCheck = {};
    let siriusHeadVoice = {};
    let siriusSpecialVoice = {};
    let l2dRulesCount = 0;
    try {
      voiceCheck = await voiceService.getInteraction({
        shipId: 'nagato',
        shipName: '长门',
        skinId: 'nagato_spine_6',
        voiceSkinId: '305055',
        zone: 'head',
      });
      cnVoiceCheck = await voiceService.getInteraction({
        shipId: 'atago',
        shipName: '爱宕',
        skinId: 'atago_l2d_2',
        voiceSkinId: '303121',
        zone: 'body',
        preferredKey: 'main1',
      });
      const rules = await voiceService.getL2dRules('9600141');
      l2dRulesCount = Array.isArray(rules) ? rules.length : 0;

      const shinanoRes = await supplyService.search({ query: '信浓', type: 'all' });
      const shinanoList = shinanoRes.items || [];
      const shinanoL2d = shinanoList.filter((x) => x.type === 'live2d');
      const shinanoDefaults = shinanoList.filter((x) => x.skinName === '默认');
      shinanoCheck = {
        total: shinanoRes.total,
        live2dCount: shinanoL2d.length,
        live2dFolders: shinanoL2d.map((x) => x.payload?.folder),
        defaultCount: shinanoDefaults.length,
      };

      const jianwuRes = await supplyService.search({ query: '建武', type: 'all' });
      const jianwuList = jianwuRes.items || [];
      const jianwuL2d = jianwuList.filter((x) => x.type === 'live2d');
      jianwuCheck = {
        total: jianwuRes.total,
        live2dCount: jianwuL2d.length,
        live2dFolders: jianwuL2d.map((x) => x.payload?.folder),
      };

      const allRes = await supplyService.search({ query: '', type: 'all', sort: 'rarity', limit: 60 });
      const allL2dRes = await supplyService.search({ query: '', type: 'live2d', limit: 200 });
      const allL2d = allL2dRes.items || [];
      const hxCount = allL2d.filter((x) => /_hx$/i.test(x.payload?.folder || '')).length;
      const emileCount = allL2d.filter((x) => /aimierbeierding_3/i.test(x.payload?.folder || '')).length;
      l2dDedupCheck = {
        indexSource: supplyService.getMeta().source,
        indexStats: supplyService.getMeta().stats,
        allTotal: allRes.total,
        firstAllRarity: allRes.items?.[0]?.rarity || '',
        firstAllType: allRes.items?.[0]?.type || '',
        returnedL2d: allL2d.length,
        l2dTotal: allL2dRes.total,
        hxCount,
        emile3Count: emileCount,
      };

      const sRes = await supplyService.search({ query: '天狼星', type: 'all' });
      const sList = sRes.items || [];
      const sL2d = sList.filter((x) => x.type === 'live2d');
      siriusSearch = {
        total: sRes.total,
        live2dCount: sL2d.length,
      };

      siriusHeadVoice = await voiceService.getInteraction({
        shipName: '天狼星',
        voiceSkinId: '202208',
        zone: 'head',
      });
      siriusSpecialVoice = await voiceService.getInteraction({
        shipName: '天狼星',
        voiceSkinId: '202208',
        zone: 'special',
      });
    } catch (err) {
      voiceCheck = { ok: false, error: err?.message };
    }

    console.log(
      'SELF_CHECK_REPORT=' +
        JSON.stringify({
          ...initialReport,
          initialDisplayMode: initialReport.initialMode,
          voiceVolume: st.window?.voiceVolume,
          l2dReport,
          scaleResizeReport,
          dockShips: st.ships.length,
          nagatoSkins: nagato?.skins?.length || 0,
          atagoSkins: atago?.skins?.length || 0,
          hasAtlasCover,
          secretaries: st.secretaries.length,
          voiceCheck,
          cnVoiceCheck,
          l2dRulesCount,
          shinanoCheck,
          jianwuCheck,
          l2dDedupCheck,
          siriusSearch,
          siriusHeadVoice,
          siriusSpecialVoice,
          consoleErrors,
        })
    );
    app.quit();
  });
}

module.exports = { attachSelfCheck };
