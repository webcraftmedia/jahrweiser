/**
 * Runs before anything else on every page (`app.head` in nuxt.config.ts) and
 * makes `localStorage` and `sessionStorage` safe to touch.
 *
 * With cookies blocked for the site, Chrome throws a `SecurityError` on merely
 * *reading* `window.localStorage`. Our own code guards against that
 * (src/utils/storage.ts), but dependencies do not: nuxt-auth-utils' session
 * plugin reads it unguarded on every start, and the page died with Nuxt's bare
 * "500 — Failed to read the 'localStorage' property". Patching each dependency
 * would last until the next one; replacing a locked storage with one in memory
 * covers them all. What is stored lives until the page is left — which is all
 * a site may have that the browser forbids to remember anything.
 *
 * `__jwStorageBlocked` tells src/utils/storage.ts that the replacement is in
 * place, so the login page can say why signing in will not work.
 *
 * A string and ES5, like the watchdog in src/components/BootFallback.vue: it is
 * inlined into the HTML, has to run before the deferred module bundle, and must
 * parse in the oldest browser we let in (.browserslistrc).
 */
export const STORAGE_GUARD = `(function(w){
function memory(){var d={},h=Object.prototype.hasOwnProperty;return{
getItem:function(k){k=String(k);return h.call(d,k)?d[k]:null},
setItem:function(k,v){d[String(k)]=String(v)},
removeItem:function(k){delete d[String(k)]},
clear:function(){d={}},
key:function(i){var k=Object.keys(d);return i>=0&&i<k.length?k[i]:null},
get length(){return Object.keys(d).length}}}
["localStorage","sessionStorage"].forEach(function(n){
try{if(w[n])return}catch(e){}
w.__jwStorageBlocked=true;
try{Object.defineProperty(w,n,{value:memory(),configurable:true,writable:true})}catch(e){}
})})(window)`
