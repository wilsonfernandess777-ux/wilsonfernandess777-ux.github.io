/* MOVA · Catálogo de festas (cores, textos e efeitos). Partilhado pelo site do cliente (mova-theme.js) e pelo painel (Festas e aparência).
   Cada festa muda: cabeçalhos, botões, realces e a fita de boas-festas no Início, mais efeitos leves (neve, confetes…) só no Início.
   O administrador escolhe a festa, pode mudar o texto e marcar datas (fora delas o site volta ao normal sozinho).
   hero/cta: 3 cores de gradiente · brand/brand2/brand3: roxo→cor da festa · ink/inkDark: texto de realce (claro/escuro)
   tint/tintDark: fundo suave (claro/escuro) · line: linhas suaves · accent: pontos e selos · fx: emojis dos efeitos. */
(function () {
  'use strict';
  var L = [
    { id: 'natal', name: 'Natal', emoji: '🎄', when: 'Dezembro', hello: 'Feliz Natal! Boas festas da MOVA.',
      hero: ['#0A4D33', '#127A4B', '#B3162B'], cta: ['#E5384B', '#CF2339', '#A3122A'], brand: '#C21F35', brand2: '#E5384B', brand3: '#FF7D8C',
      ink: '#B3162B', inkDark: '#FF9AA6', tint: '#FDECEE', tintDark: '#3A1620', line: '#F6CBD1', accent: '#FFC94A', fx: ['❄️', '❄️', '❄️', '✨'] },
    { id: 'ano-novo', name: 'Ano Novo', emoji: '🎆', when: '31 de dezembro a 1 de janeiro', hello: 'Feliz Ano Novo! Tudo de bom da MOVA.',
      hero: ['#140B3A', '#2F1B7A', '#B07A00'], cta: ['#E3A008', '#C98A00', '#9A6500'], brand: '#B07A00', brand2: '#E3A008', brand3: '#FFD36B',
      ink: '#8A5E00', inkDark: '#FFD36B', tint: '#FFF4D6', tintDark: '#3A2C08', line: '#F2DDA0', accent: '#FFD36B', fx: ['✨', '🎆', '⭐', '🎉'] },
    { id: 'aniversario', name: 'Aniversário / Lançamento', emoji: '🎉', when: 'No dia do lançamento e em cada aniversário', hello: 'A MOVA faz anos! Obrigado por estares connosco.',
      hero: ['#4318C9', '#8B2FC9', '#E0457B'], cta: ['#8B6BFF', '#6F3BEA', '#C2357D'], brand: '#6F3BEA', brand2: '#8B6BFF', brand3: '#FFA3CF',
      ink: '#6A2BD8', inkDark: '#C9B0FF', tint: '#F3E9FF', tintDark: '#2D1A5E', line: '#E1CCFA', accent: '#FFB020', fx: ['🎉', '🎈', '✨', '🎊'] },
    { id: 'pascoa', name: 'Páscoa', emoji: '🐣', when: 'Março ou abril', hello: 'Feliz Páscoa! Da equipa MOVA.',
      hero: ['#6A44D8', '#9B72EE', '#E58CC0'], cta: ['#8F67F0', '#7A4FE3', '#6038C9'], brand: '#7A4FE3', brand2: '#9B72EE', brand3: '#E7B4D5',
      ink: '#6A3FD0', inkDark: '#D2BBFF', tint: '#F4ECFF', tintDark: '#2B1C5A', line: '#E1D0FA', accent: '#FFC94A', fx: ['🐣', '🌷', '🥚', '🌼'] },
    { id: 'namorados', name: 'Dia dos Namorados', emoji: '💖', when: '14 de fevereiro', hello: 'Feliz Dia dos Namorados! Com carinho, MOVA.',
      hero: ['#8E0F45', '#D02D6B', '#FF7FA5'], cta: ['#E8457F', '#CE2468', '#A3114F'], brand: '#CE2468', brand2: '#E8457F', brand3: '#FF9DBB',
      ink: '#B8175A', inkDark: '#FF9DBB', tint: '#FFE9F1', tintDark: '#3A1428', line: '#F8C7D9', accent: '#FFC94A', fx: ['💖', '💕', '❤️', '✨'] },
    { id: 'mulher', name: 'Dia da Mulher', emoji: '🌸', when: '8 de março', hello: 'Feliz Dia da Mulher! A MOVA celebra-te.',
      hero: ['#5415D9', '#8E2DC4', '#D6428F'], cta: ['#A04BE0', '#8A30CC', '#6A1FAE'], brand: '#8A30CC', brand2: '#A04BE0', brand3: '#E7A6F5',
      ink: '#7A22BE', inkDark: '#DDB0F7', tint: '#F6EAFE', tintDark: '#32184F', line: '#E6CDF6', accent: '#FFB020', fx: ['🌸', '🌺', '✨', '🌷'] },
    { id: 'mae', name: 'Dia da Mãe', emoji: '💐', when: 'Maio', hello: 'Feliz Dia da Mãe! A MOVA celebra-te.',
      hero: ['#6B2A92', '#B1479E', '#F08AB0'], cta: ['#C0539F', '#A93C8B', '#842A6C'], brand: '#A93C8B', brand2: '#C0539F', brand3: '#F2A6CB',
      ink: '#9A2F7E', inkDark: '#F2A6CB', tint: '#FDEAF5', tintDark: '#391638', line: '#F2CBE3', accent: '#FFC94A', fx: ['🌷', '💐', '🌸', '💗'] },
    { id: 'crianca', name: 'Dia da Criança', emoji: '🎈', when: '1 de junho', hello: 'Feliz Dia da Criança! Parabéns, pequenos!',
      hero: ['#2456E8', '#1B93E0', '#FFB020'], cta: ['#3C7BFF', '#2457E6', '#1A3FB8'], brand: '#2457E6', brand2: '#3C7BFF', brand3: '#8FD0FF',
      ink: '#1B45C4', inkDark: '#9CC7FF', tint: '#E8F1FF', tintDark: '#11254F', line: '#C8DBFA', accent: '#FFB020', fx: ['🎈', '🌈', '⭐', '🎉'] },
    { id: 'independencia', name: 'Independência de Angola', emoji: '⭐', when: '11 de novembro', hello: 'Viva Angola! Feliz Dia da Independência.',
      hero: ['#14090B', '#8E1B24', '#D3202F'], cta: ['#E0343F', '#D3202F', '#A5131E'], brand: '#C41C29', brand2: '#E0343F', brand3: '#FF7A83',
      ink: '#B3171F', inkDark: '#FF8F97', tint: '#FDEBEC', tintDark: '#3A1218', line: '#F6C8CC', accent: '#FFCB05', fx: ['⭐', '✨', '⭐'] },
    { id: 'carnaval', name: 'Carnaval', emoji: '🎭', when: 'Fevereiro ou março', hello: 'Bom Carnaval! Com alegria, MOVA.',
      hero: ['#5415D9', '#D6317F', '#FF7A1A'], cta: ['#9A4BF0', '#7C37E0', '#C2357D'], brand: '#7C37E0', brand2: '#9A4BF0', brand3: '#FFA3CF',
      ink: '#6D2BD2', inkDark: '#D2B8FF', tint: '#F4E9FF', tintDark: '#2F1A5F', line: '#E3CEFA', accent: '#FF7A1A', fx: ['🎭', '🎊', '🎉', '✨'] },
    { id: 'black-friday', name: 'Black Friday', emoji: '🏷️', when: 'Última sexta-feira de novembro', hello: 'É Black Friday na MOVA!',
      hero: ['#07070F', '#1A1033', '#3A1A8A'], cta: ['#FF8A2A', '#F26A0C', '#C94A00'], brand: '#E65A05', brand2: '#FF8A2A', brand3: '#FFC48A',
      ink: '#C94A00', inkDark: '#FFB36B', tint: '#FFEEDD', tintDark: '#3A210C', line: '#F8D5B4', accent: '#FFB020', fx: ['🏷️', '💥', '✨', '⭐'] }
  ];
  var by = {};
  L.forEach(function (f) { by[f.id] = f; });
  window.MOVA_FESTAS = Object.freeze({ list: L, byId: by });
})();
