// ==========================================================
//  PHONE RECIPES APP
//  真資料版：骰子 + AI 生成（食譜 / 週計畫，貼合角色飲食文化）
// ==========================================================

;(function () {
  'use strict';

  function _precRecipes(ownerCharId) {
    return PAU.list('recipesData', ownerCharId).filter(function (x) { return x.type === 'recipe'; });
  }
  function _precPlan(ownerCharId) {
    return PAU.list('recipesData', ownerCharId).filter(function (x) { return x.type === 'plan'; });
  }

  function _precBuildListHTML(ownerCharId) {
    var recipes = _precRecipes(ownerCharId);
    var plan = _precPlan(ownerCharId);
    if (!recipes.length && !plan.length) {
      return PAU.emptyHTML(
        '<path d="M16 8v30M10 8v8a6 6 0 0012 0V8"/><path d="M34 8v12l-4 4v14"/>',
        'No recipes yet',
        'Tap the dice icon to generate'
      );
    }

    var h = '';
    var featured = recipes.filter(function (r) { return r.featured; })[0] || recipes[0];
    if (featured) {
      h += '<div class="papp-recipe-featured" onclick="openRecipeDetail(\'' + PAU.escAttr(featured.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<div class="papp-recipe-featured-img" style="background:' + PAU.gradient(featured.name) + '"></div>' +
        '<div class="papp-recipe-featured-info">' +
          '<div class="papp-recipe-featured-title">' + PAU.esc(featured.name) + '</div>' +
          '<div class="papp-recipe-featured-meta">' + (featured.timeMin || 0) + ' min \u00B7 ' +
            PAU.esc(featured.difficulty || '') + ' \u00B7 ' + PAU.esc(featured.category || '') + '</div>' +
        '</div></div>';
    }

    h += '<div class="papp-section" style="padding-top:4px">My Recipes</div>';
    recipes.forEach(function (r) {
      h += '<div class="papp-item" onclick="openRecipeDetail(\'' + PAU.escAttr(r.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<div class="papp-recipe-icon"><svg viewBox="0 0 20 20"><path d="M9 3v14M6 3v5a3 3 0 006 0V3"/><path d="M15 3v6l-2 2v7"/></svg></div>' +
        '<div class="papp-item-content">' +
          '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(r.name) + '</span>' +
          '<span class="papp-item-time">' + (r.timeMin || 0) + ' min</span></div>' +
          '<div class="papp-item-sub">' + PAU.esc(r.difficulty || '') + ' \u00B7 ' + PAU.esc(r.category || '') + '</div>' +
        '</div><span class="papp-item-chevron">&gt;</span></div>';
    });

    if (plan.length) {
      h += '<div class="papp-section">This Week\'s Plan</div>';
      plan.forEach(function (p) {
        h += '<div class="papp-item"><div class="papp-item-content">' +
          '<div class="papp-item-name" style="font-size:13px;color:rgba(255,255,255,.6)">' +
          PAU.esc(p.day + ': ' + p.meals) + '</div></div></div>';
      });
    }
    return h;
  }

  function _precBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the RECIPES app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 6-10 recipes and a 5-day meal plan.\n\n' +
      'GROUNDING:\n' +
      '  - Food culture MUST match the owner\'s region, class, and world.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions a dish, cooking, or a date/dinner,\n' +
      '    include matching recipes.\n\n' +
      'RECIPES (each):\n' +
      '  - "name"       : dish name (owner\'s native language)\n' +
      '  - "timeMin"    : integer\n' +
      '  - "difficulty" : Easy | Medium | Hard\n' +
      '  - "category"   : Breakfast | Lunch | Dinner | Dessert | Quick\n' +
      '  - "thoughts"   : 1 private sentence about this dish\n' +
      '  - "ingredients": array of 3-8 strings (native language)\n' +
      '  - "steps"      : array of 3-8 strings (native language)\n' +
      '  - "featured"   : true for EXACTLY ONE\n\n' +
      'PLAN (exactly 5 days, Mon-Fri):\n' +
      '  - "day"   : Mon | Tue | Wed | Thu | Fri\n' +
      '  - "meals" : "Breakfast / Lunch / Dinner"\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "recipes": [ { "name": "Avocado Toast", "timeMin": 10, "difficulty": "Easy", "category": "Breakfast", "thoughts": "...", "ingredients": ["...", "..."], "steps": ["...", "..."], "featured": true } ],\n' +
      '  "plan": [ { "day": "Mon", "meals": "Oatmeal / Sandwich / Stir-Fry" } ]\n' +
      '}\n';
  }

  function _precNormalize(obj, ownerCharId) {
    var now = Date.now();
    var out = [];
    var recipes = Array.isArray(obj.recipes) ? obj.recipes : [];
    var hasFeatured = recipes.some(function (r) { return r && r.featured; });
    recipes.forEach(function (r, i) {
      if (!r || !r.name) return;
      out.push({
        id: 'recipe_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'recipe',
        name: String(r.name).trim(),
        timeMin: Math.max(0, parseInt(r.timeMin, 10) || 0),
        difficulty: (r.difficulty != null) ? String(r.difficulty).trim() : '',
        category: (r.category != null) ? String(r.category).trim() : '',
        thoughts: (r.thoughts != null) ? String(r.thoughts).trim() : '',
        ingredients: Array.isArray(r.ingredients) ? r.ingredients.filter(function (x) { return x && String(x).trim(); }).map(function (x) { return String(x).trim(); }).slice(0, 10) : [],
        steps: Array.isArray(r.steps) ? r.steps.filter(function (x) { return x && String(x).trim(); }).map(function (x) { return String(x).trim(); }).slice(0, 10) : [],
        featured: hasFeatured ? !!r.featured : (i === 0)
      });
    });
    (Array.isArray(obj.plan) ? obj.plan : []).forEach(function (p, i) {
      if (!p || !p.day) return;
      out.push({
        id: 'plan_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'plan',
        day: String(p.day).trim(),
        meals: (p.meals != null) ? String(p.meals).trim() : ''
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _precDetailHTML(r) {
    var h = '';
    h += PDetail.hero(r.id || r.name, r.category || '');
    h += PDetail.meta([
      { label: 'Time', value: r.timeMin ? r.timeMin + ' min' : '' },
      { label: 'Difficulty', value: r.difficulty || '' },
      { label: 'Category', value: r.category || '' }
    ]);
    if (r.ingredients && r.ingredients.length) {
      h += PDetail.section('\u98DF\u6750');
      h += PDetail.list(r.ingredients.map(function (x) { return { title: x }; }));
    }
    if (r.steps && r.steps.length) {
      h += PDetail.section('\u6B65\u9A5F');
      h += PDetail.list(r.steps.map(function (x) { return { title: x }; }));
    }
    if (r.thoughts) h += PDetail.quote('\u5FC3\u5F97', r.thoughts);
    if (!r.ingredients.length && !r.steps.length) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u98DF\u6750\u8207\u6B65\u9A5F');
    return h;
  }

  window.openRecipeDetail = function (id) {
    var r = PDetail.byId(_precRecipes(PAU.ownerCharId()), id);
    if (!r) { showToast('Recipe not found'); return; }
    PDetail.open({ appId: 'recipes', title: r.name, bodyHTML: _precDetailHTML(r) });
  };

  window.rollRecipesData = function () {
    return PAU.generate({
      appId: 'recipes', stateKey: 'recipesData',
      makePrompt: _precBuildPrompt, normalize: _precNormalize,
      loadingText: 'Cooking...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.recipes = function () {
      PAU.injectDice('rollRecipesData');
      return _precBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__precTest = { buildListHTML: _precBuildListHTML, buildPrompt: _precBuildPrompt, normalize: _precNormalize };
  console.log('[phone-recipes.js] loaded');
})();
