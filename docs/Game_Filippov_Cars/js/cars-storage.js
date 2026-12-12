(function (global) {
  'use strict';

  const KEYS = {
    SESSION_USERS: 'cars_f1_users_v4',
    LEADERBOARD: 'cars_f1_leaderboard_v4',
    LAST_RESULT: 'cars_f1_last_result_v4'
  };

  function readJson(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  global.CarsAppStorage = {
    getUsers: function () {
      return readJson(KEYS.SESSION_USERS, null);
    },
    saveUsers: function (p1, p2, twoPlayers) {
      const data = {
        p1: String(p1 || 'Игрок 1').trim().slice(0, 22),
        p2: String(p2 || 'Игрок 2').trim().slice(0, 22),
        twoPlayers: Boolean(twoPlayers)
      };
      writeJson(KEYS.SESSION_USERS, data);
      return data;
    },
    getLeaderboard: function () {
      const list = readJson(KEYS.LEADERBOARD, []);
      if (!Array.isArray(list)) return [];
      return list.slice().sort(function (a, b) {
        if ((b.totalScore || 0) !== (a.totalScore || 0)) return (b.totalScore || 0) - (a.totalScore || 0);
        return (b.levelsPassed || 0) - (a.levelsPassed || 0);
      });
    },
    saveGameResult: function (record) {
      const entry = {
        id: Date.now() + '-' + Math.floor(Math.random() * 10000),
        playerName: record.playerName || 'Игрок',
        mode: record.mode || '1 игрок',
        levelsPassed: record.levelsPassed || 0,
        totalScore: Math.max(0, Math.round(record.totalScore || 0)),
        penalties: Math.max(0, Math.round(record.penalties || 0)),
        date: new Date().toLocaleDateString('ru-RU') + ' ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      };
      const board = readJson(KEYS.LEADERBOARD, []);
      board.push(entry);
      writeJson(KEYS.LEADERBOARD, board);
      writeJson(KEYS.LAST_RESULT, entry);
      return entry;
    },
    getLastResult: function () {
      return readJson(KEYS.LAST_RESULT, null);
    },
    clearLeaderboard: function () {
      writeJson(KEYS.LEADERBOARD, []);
      try { global.localStorage.removeItem(KEYS.LAST_RESULT); } catch (e) {}
    }
  };
})(window);
