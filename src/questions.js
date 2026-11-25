const questions = [
  {
    id: "q01", category: "waits", topic: "两面听",
    tip: "保留 4条、5条，3条和6条都能补成顺子。",
    jing: 16, hand: [0, 1, 2, 3, 4, 5, 9, 10, 11, 21, 22, 24, 24, 27],
    scoring: { discard: 27, draw: 16, pattern: "平胡", dealer: 0, openingJing: [5, 2, 1, 0], otherJing: [1, 0, 0] }
  },
  {
    id: "q02", category: "waits", topic: "嵌张听牌",
    tip: "2筒和4筒之间缺3筒。比较听口时也要把能补缺口的正副精算进去。",
    jing: 1, hand: [10, 12, 19, 19, 19, 21, 21, 21, 21, 26, 26, 29, 29, 29],
  },
  {
    id: "q03", category: "honors", topic: "风牌成顺",
    tip: "三张不同的风牌可以成一组。这里多出的一张西还能用于凑对子或另一组风牌。",
    jing: 8, hand: [2, 3, 4, 16, 19, 19, 23, 24, 25, 27, 28, 29, 29, 30],
  },
  {
    id: "q04", category: "jing", topic: "精牌留用",
    tip: "两张7条都是正精。保留它们，可以用不同的方式补顺子或将牌。",
    jing: 24, hand: [13, 14, 15, 16, 16, 16, 16, 22, 23, 24, 24, 27, 33, 33],
    scoring: { discard: 27, draw: 25, pattern: "平胡", dealer: 1, otherJing: [1, 0, 0] }
  },
  {
    id: "q05", category: "pairs", topic: "七对取舍",
    tip: "从三张南中打掉一张，留下六对和单张4条，摸4条或精牌即可凑齐七对。",
    jing: 16, hand: [6, 6, 18, 18, 21, 23, 23, 28, 28, 28, 31, 31, 33, 33],
    scoring: { discard: 28, draw: 16, pattern: "小七对", dealer: 1, otherJing: [0, 1, 0] }
  },
  {
    id: "q06", category: "thirteen", topic: "十三烂",
    tip: "打4万可留下2万、5万、8万，同花色的相邻牌号至少相差3。",
    jing: 19, hand: [1, 3, 4, 7, 9, 12, 15, 22, 25, 27, 28, 29, 30, 32],
  },
  {
    id: "q07", category: "honors", topic: "三元牌成顺",
    tip: "中、发、白已经成一组。按这组保留时，可以集中比较数牌的听口。",
    jing: 14, hand: [3, 4, 13, 13, 13, 22, 23, 23, 24, 24, 25, 31, 32, 33],
  },
  {
    id: "q08", category: "jing", topic: "副精留用",
    tip: "南是正精，手中的西是副精。打北可以保留西补数牌的缺口。",
    jing: 28, hand: [6, 7, 8, 13, 14, 14, 14, 19, 19, 20, 21, 22, 29, 30],
  },
  {
    id: "q09", category: "pairs", topic: "七对取舍",
    tip: "三张1筒拆掉一张可留一对，单张5万和精牌就是下一摸的听口。",
    jing: 8, hand: [1, 1, 4, 7, 7, 9, 9, 9, 18, 18, 26, 26, 28, 28],
  },
  {
    id: "q10", category: "thirteen", topic: "七星十三烂",
    tip: "七种字牌都已齐，重点是舍掉间距不足的数牌。",
    jing: 8, hand: [3, 4, 7, 10, 13, 19, 25, 27, 28, 29, 30, 31, 32, 33],
  },
  {
    id: "q11", category: "waits", topic: "多种听法",
    tip: "打6条后，1条和3条都能补齐条子，正副精也能补牌。",
    jing: 16, hand: [4, 5, 6, 13, 13, 13, 18, 19, 19, 19, 23, 29, 29, 29],
  },
  {
    id: "q12", category: "thirteen", topic: "十三烂进张",
    tip: "北是唯一缺少的字牌，摸北有机会成七星。补足间距的数牌也可以成普通十三烂。",
    jing: 21, hand: [3, 4, 7, 9, 12, 20, 23, 26, 27, 28, 29, 31, 32, 33],
  },
  {
    id: "q13", category: "jing", topic: "精牌留用",
    tip: "保留正精4筒，让条子可以按不同方式成组，因此听口能覆盖多个牌号。",
    jing: 12, hand: [5, 6, 7, 12, 21, 22, 23, 24, 25, 25, 32, 32, 32, 33],
  },
  {
    id: "q14", category: "honors", topic: "风牌成顺",
    tip: "东、西、北已经成一组。保留这组，可以比较筒子的两面搭子。",
    jing: 2, hand: [5, 6, 7, 10, 10, 11, 14, 14, 24, 25, 26, 27, 29, 30],
  },
  {
    id: "q15", category: "thirteen", topic: "七星十三烂",
    tip: "七星需要七种字牌都以本张出现，这手缺发。补数牌也能听普通十三烂。",
    jing: 1, hand: [0, 3, 6, 9, 13, 15, 20, 26, 27, 28, 29, 30, 31, 33],
  },
  {
    id: "q16", category: "waits", topic: "听口比较",
    tip: "比较的是所有听口加起来还可能剩几张。翻开的正精、手牌和本次舍牌都已知。",
    jing: 4, hand: [1, 1, 1, 3, 4, 5, 8, 8, 11, 18, 19, 20, 20, 21],
  },
];

const advancedQuestions = [
  {
    id: "q17", category: "entry", goal: "entry", topic: "两组搭子",
    jing: 16, hand: [0, 1, 2, 3, 4, 5, 9, 10, 11, 21, 23, 27, 30, 33],
  },
  {
    id: "q18", category: "entry", goal: "entry", topic: "五对补一对",
    jing: 16, hand: [0, 0, 4, 4, 8, 8, 9, 9, 14, 14, 20, 24, 27, 33],
  },
  {
    id: "q19", category: "entry", goal: "entry", topic: "十三烂去重",
    jing: 10, hand: [0, 0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 27, 28, 29],
  },
  {
    id: "q20", category: "entry", goal: "entry", topic: "三元牌搭子",
    jing: 5, hand: [2, 3, 4, 9, 9, 9, 10, 12, 26, 27, 28, 30, 31, 32],
  },
  {
    id: "q21", category: "build", goal: "build", topic: "保留多组搭子",
    jing: 16, hand: [0, 1, 2, 3, 4, 5, 9, 12, 14, 21, 23, 27, 30, 33],
  },
  {
    id: "q22", category: "build", goal: "build", topic: "四对继续做七对",
    jing: 15, hand: [0, 0, 4, 4, 8, 8, 9, 9, 14, 17, 20, 24, 27, 33],
  },
  {
    id: "q23", category: "build", goal: "build", topic: "十三烂拆重复牌",
    jing: 10, hand: [0, 0, 3, 6, 9, 9, 12, 15, 18, 21, 24, 27, 27, 28],
  },
  {
    id: "q24", category: "build", goal: "build", topic: "数牌与字牌的搭子",
    jing: 5, hand: [2, 3, 4, 9, 9, 9, 10, 12, 20, 22, 26, 27, 31, 32],
  },
];

const practiceTopics = [
  { id: "jing", label: "精牌留用", description: "比较留下正精、副精后有哪些听口。" },
  { id: "pairs", label: "七对取舍", description: "练习保对子、拆刻子，比较七对的听口。" },
  { id: "thirteen", label: "十三烂与七星十三烂", description: "比较数牌间距和字牌齐全时的舍牌。" },
  { id: "waits", label: "听口与余张", description: "比较不同舍牌能听几种牌，最多还剩几张。" },
  { id: "honors", label: "字牌成顺", description: "练习用风牌或中、发、白成组。" },
  { id: "entry", label: "摸牌入听", description: "打完还没听，比较下一摸能入听的牌。" },
  { id: "build", label: "上牌做牌", description: "还差两次摸打才可能听，先找能缩短距离的进张。" },
];
