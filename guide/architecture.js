document.querySelectorAll('.bar .btn[data-mode]').forEach(function(b){
  b.addEventListener('click',function(){
    document.querySelectorAll('.bar .btn[data-mode]').forEach(function(x){x.classList.remove('on')});
    b.classList.add('on');
    document.body.className='mode-'+b.dataset.mode;
  });
});
// Print button (was an inline onclick, which extension pages do not allow).
document.querySelectorAll('[data-print]').forEach(function(b){ b.addEventListener('click', function(){ window.print(); }); });
// Opened from the extension with ?mode=plain|tech and #sN: honour both.
(function(){
  var mode = new URLSearchParams(location.search).get('mode');
  var b = mode && document.querySelector('.bar .btn[data-mode="' + mode + '"]');
  if (b) b.click();
})();

