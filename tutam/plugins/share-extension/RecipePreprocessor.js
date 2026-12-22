/**
 * Runs inside Safari, on the page someone is looking at, and only when they
 * choose "Tutam" in the share menu. ShareViewController.swift gets the result.
 *
 * It hands over the page as Safari has it, so the app need not load it again:
 * that also works for sites that refuse apps. Scripts, styles, pictures and
 * all attributes that the reader in src/logic/importRecipe.ts does not look at
 * stay behind; what is left of a page is about 40 KB.
 */
var RecipePreprocessor = function () {};

RecipePreprocessor.prototype = {
  run: function (parameters) {
    var page = { url: document.URL, title: document.title };
    try {
      page.selection = String(window.getSelection() || '');
      page.html = reduced(document);
    } catch (error) {
      // The address is enough: the app opens the page itself then.
    }
    parameters.completionFunction(page);
  },
};

var LONGEST = 1000000;

function reduced(document) {
  var page = document.documentElement.cloneNode(true);
  var data = '';
  each(page, 'script[type="application/ld+json" i]', function (script) {
    data += script.outerHTML;
    script.remove();
  });
  each(
    page,
    'script, style, noscript, template, svg, img, picture, video, audio, canvas, iframe, link:not([rel="canonical" i])',
    function (element) {
      element.remove();
    },
  );
  each(page, '*', function (element) {
    for (var i = element.attributes.length - 1; i >= 0; i--) {
      var attribute = element.attributes[i];
      if (!isRead(attribute.name.toLowerCase(), attribute.value, element)) element.removeAttribute(attribute.name);
    }
  });
  // The recipe data goes first, so that a cut at the end of a very long page never hits it.
  return (data + page.outerHTML.replace(/<!--[\s\S]*?-->/g, '')).slice(0, LONGEST);
}

function each(page, selector, change) {
  Array.prototype.forEach.call(page.querySelectorAll(selector), change);
}

/** The attributes of recipe markup: microdata, RDFa, and the class names of h-recipe. */
function isRead(name, value, element) {
  if (/^(?:itemscope|itemtype|itemprop|itemref|id|content|datetime|property|typeof|name|type|rel)$/.test(name))
    return true;
  if (name === 'href') return element.tagName === 'LINK';
  return (
    name === 'class' &&
    /\b(?:h-?recipe|p-(?:name|ingredient|yield|summary)|e-instructions|dt-duration|fn|ingredient|instructions|yield|duration|summary)\b/.test(
      value,
    )
  );
}

// Safari looks for a variable of this name.
var ExtensionPreprocessingJS = new RecipePreprocessor();
