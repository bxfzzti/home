import { formatWan, formatYuan } from './ledger-core.mjs';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderDiscussionCardPng(vm, customTitle = '') {
  if (!vm || !vm.ok) return null;
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const { input, result, display, advanced, chart } = vm;
  const font = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';

  // Background
  ctx.fillStyle = '#f5f5f7';
  ctx.fillRect(0, 0, width, height);

  // Outer card
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 48, 48, width - 96, height - 96, 36);
  ctx.fill();
  ctx.strokeStyle = '#e5e5ea';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header
  ctx.fillStyle = '#0071e3';
  roundRect(ctx, 92, 92, 52, 52, 14);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 30px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('⌂', 118, 118);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1d1d1f';
  ctx.font = `700 30px ${font}`;
  ctx.fillText(customTitle ? `买房小账本 · ${customTitle}` : '买房小账本 · 家庭讨论卡', 164, 92);
  ctx.fillStyle = '#6e6e73';
  ctx.font = `400 22px ${font}`;
  const typeText = input.type === 'mixed' ? '组合贷' : input.type === 'bank' ? '商业贷' : '公积金';
  const methodText = input.method === 'annuity' ? '等额本息' : '等额本金';
  ctx.fillText(`总价 ${input.price} 万 · 首付 ${input.down} 万 · ${typeText} · ${methodText} · ${input.years} 年`, 164, 132);

  // Hero payment box
  ctx.fillStyle = '#f7f9fc';
  roundRect(ctx, 92, 194, width - 184, 184, 24);
  ctx.fill();
  ctx.strokeStyle = '#e4ebf5';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#6e6e73';
  ctx.font = `500 22px ${font}`;
  ctx.fillText(display.paymentTitle, 128, 224);

  ctx.fillStyle = '#1d1d1f';
  ctx.font = `700 68px ${font}`;
  ctx.fillText(`${display.monthlyText} 元/月`, 128, 260);

  ctx.fillStyle = '#0071e3';
  ctx.font = `600 23px ${font}`;
  const subPay = advanced && advanced.hasOffset
    ? `工资卡自掏 ${advanced.outOfPocketText} 元/月（公积金冲还 ${advanced.offsetUsedText} 元）`
    : display.loanDetail;
  ctx.fillText(subPay, 128, 340);

  // 4 stats grid
  const stats = [
    {
      label: advanced && advanced.hasPending ? '提取前买后现金' : '买后剩余现金',
      value: display.remainingText,
      sub: advanced && advanced.hasPending ? `提取后 ${advanced.remainingAfterPendingText}` : `底线 ${input.reserve} 万`,
    },
    {
      label: '首月收支结余',
      value: display.surplusText,
      sub: `月入 ${input.income}万 / 支出 ${input.expenses}万`,
    },
    {
      label: '贷款总额',
      value: display.totalText,
      sub: `利率 ${input.type !== 'fund' ? input.bankRate + '%' : ''}${input.type === 'mixed' ? ' / ' : ''}${input.type !== 'bank' ? input.fundRate + '%' : ''}`,
    },
    {
      label: '全期总利息',
      value: display.interestText,
      sub: advanced && advanced.hasTradeIn ? `含卖旧净得 ${advanced.tradeInNetText}` : `税费${input.fees}万 · 装修${input.renovation}万`,
    },
  ];

  const colW = (width - 184 - 24) / 2;
  const boxH = 122;
  stats.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = 92 + col * (colW + 24);
    const sy = 404 + row * (boxH + 18);
    ctx.fillStyle = '#fbfbfd';
    roundRect(ctx, sx, sy, colW, boxH, 20);
    ctx.fill();
    ctx.strokeStyle = '#ececf2';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#6e6e73';
    ctx.font = `500 20px ${font}`;
    ctx.fillText(st.label, sx + 24, sy + 20);
    ctx.fillStyle = '#1d1d1f';
    ctx.font = `700 36px ${font}`;
    ctx.fillText(st.value, sx + 24, sy + 50);
    ctx.fillStyle = '#86868b';
    ctx.font = `400 18px ${font}`;
    ctx.fillText(st.sub, sx + 24, sy + 92);
  });

  // Chart panel
  const chartY = 690;
  const chartH = 290;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 92, chartY, width - 184, chartH, 24);
  ctx.fill();
  ctx.strokeStyle = '#ececf2';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#1d1d1f';
  ctx.font = `600 22px ${font}`;
  ctx.fillText('未来 36 个月现金走势（万元）', 124, chartY + 22);

  const px0 = 152;
  const px1 = width - 130;
  const py0 = chartY + 72;
  const py1 = chartY + chartH - 46;
  const xMap = (i) => px0 + (i / 36) * (px1 - px0);
  const yMap = (v) => py1 - ((v - chart.minVal) / chart.span) * (py1 - py0);

  for (let j = 0; j < 4; j++) {
    const val = chart.minVal + (j * chart.span) / 3;
    const gy = yMap(val);
    ctx.beginPath();
    ctx.strokeStyle = '#efeff4';
    ctx.lineWidth = 1.5;
    ctx.moveTo(px0, gy);
    ctx.lineTo(px1, gy);
    ctx.stroke();
    ctx.fillStyle = '#86868b';
    ctx.font = `400 18px ${font}`;
    ctx.textAlign = 'right';
    ctx.fillText((val / 10000).toFixed(0), px0 - 12, gy - 10);
  }
  ctx.textAlign = 'left';

  if (chart.eventWindow) {
    const ex1 = xMap(Math.max(0, chart.eventWindow.start - 1));
    const ex2 = xMap(chart.eventWindow.end);
    ctx.fillStyle = 'rgba(255, 149, 0, 0.12)';
    ctx.fillRect(ex1, py0, Math.max(4, ex2 - ex1), py1 - py0);
  }

  const ry = yMap(chart.reserve);
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = '#8e8e93';
  ctx.lineWidth = 2;
  ctx.moveTo(px0, ry);
  ctx.lineTo(px1, ry);
  ctx.stroke();
  ctx.restore();

  chart.paths.forEach((s) => {
    ctx.beginPath();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    s.values.forEach((v, idx) => {
      const cx = xMap(idx);
      const cy = yMap(v);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  });

  ctx.fillStyle = '#86868b';
  ctx.font = `400 18px ${font}`;
  ctx.textAlign = 'center';
  [0, 12, 24, 36].forEach((m) => {
    ctx.fillText(m === 0 ? '买后' : `${m}个月`, xMap(m), py1 + 12);
  });
  ctx.textAlign = 'left';

  // Scenario notes
  let noteY = 1004;
  display.scenarioNotes.forEach((sn) => {
    ctx.fillStyle = sn.color;
    ctx.beginPath();
    ctx.arc(104, noteY + 13, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a3a3c';
    ctx.font = `500 21px ${font}`;
    ctx.fillText(sn.text, 124, noteY);
    noteY += 36;
  });

  if (advanced && advanced.hasPrepay && advanced.prepay && advanced.prepay.ok) {
    const pp = advanced.prepay;
    ctx.fillStyle = '#0071e3';
    ctx.font = `500 20px ${font}`;
    ctx.fillText(
      `提前还 ${formatWan(pp.actualPrepayYuan)}（第${pp.prepayMonth}月）：缩年限省息 ${formatWan(pp.shortenTerm.savedInterest)} ｜ 降月供省息 ${formatWan(pp.reducePayment.savedInterest)}`,
      96,
      noteY + 8
    );
  }

  // Footer
  ctx.strokeStyle = '#ececf2';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(92, height - 134);
  ctx.lineTo(width - 92, height - 134);
  ctx.stroke();

  ctx.fillStyle = '#6e6e73';
  ctx.font = `400 19px ${font}`;
  ctx.fillText('纯本地条件测算，不代表银行审批承诺或买卖建议。完整计算与多方案对比见 home.dayai.vip', 92, height - 108);
  ctx.fillStyle = '#86868b';
  ctx.font = `500 18px ${font}`;
  ctx.fillText(`生成时间：${new Date().toLocaleDateString('zh-CN')}`, 92, height - 78);

  return canvas.toDataURL('image/png');
}
