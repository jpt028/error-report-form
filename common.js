(function () {
    var ER = window.ER = window.ER || {};

    ER.byId = function (id) {
        return document.getElementById(id);
    };

    ER.escapeHtml = function (value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    ER.todayValue = function () {
        var now = new Date();
        var month = String(now.getMonth() + 1);
        var day = String(now.getDate());
        if (month.length < 2) month = '0' + month;
        if (day.length < 2) day = '0' + day;
        return now.getFullYear() + '-' + month + '-' + day;
    };

    ER.formatDate = function (value) {
        var text = String(value || '').trim();
        if (!text) return '';
        var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
        if (!match) return text;
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var month = months[parseInt(match[2], 10) - 1] || match[2];
        return match[3] + ' ' + month + ' ' + match[1].slice(-2);
    };

    ER.formatTimestamp = function (value) {
        var text = String(value || '').trim();
        if (!text) return '';
        var date = new Date(text);
        if (isNaN(date.getTime())) return text;
        return date.toLocaleString(undefined, {
            year: 'numeric',
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    ER.nowStamp = function () {
        return new Date().toLocaleString(undefined, {
            year: 'numeric',
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    ER.configOk = function () {
        var cfg = window.ERROR_REPORT_CONFIG;
        return !!(cfg && cfg.appsScriptUrl && cfg.appsScriptUrl.indexOf('PASTE_') !== 0);
    };

    ER.jsonpGet = function (params, onSuccess, onError) {
        if (!ER.configOk()) {
            onError();
            return;
        }
        var query = [];
        for (var key in params) {
            if (Object.prototype.hasOwnProperty.call(params, key)) {
                query.push(encodeURIComponent(key) + '=' + encodeURIComponent(params[key]));
            }
        }
        var callback = 'erCb_' + new Date().getTime() + '_' + Math.floor(Math.random() * 100000);
        query.push('callback=' + encodeURIComponent(callback));
        query.push('_=' + new Date().getTime());

        var script = document.createElement('script');
        var timer = null;
        var finished = false;

        function cleanup() {
            if (timer) clearTimeout(timer);
            if (script.parentNode) script.parentNode.removeChild(script);
            try { delete window[callback]; } catch (err) { window[callback] = null; }
        }

        window[callback] = function (data) {
            if (finished) return;
            finished = true;
            cleanup();
            onSuccess(data || {});
        };
        script.src = window.ERROR_REPORT_CONFIG.appsScriptUrl + '?' + query.join('&');
        script.onerror = function () {
            if (finished) return;
            finished = true;
            cleanup();
            onError();
        };
        timer = setTimeout(function () {
            if (finished) return;
            finished = true;
            cleanup();
            onError();
        }, 45000);
        document.body.appendChild(script);
    };

    ER.postPayload = function (payload, onDone) {
        if (!ER.configOk()) {
            onDone(false);
            return;
        }
        fetch(window.ERROR_REPORT_CONFIG.appsScriptUrl, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload)
        }).then(function () {
            onDone(true);
        }).catch(function () {
            onDone(false);
        });
    };

    ER.waitFor = function (check, onReady, onTimeout, attempts, delay) {
        var left = typeof attempts === 'number' ? attempts : 20;
        var wait = typeof delay === 'number' ? delay : 1500;

        function attempt() {
            check(function (ready) {
                if (ready) {
                    onReady();
                    return;
                }
                left--;
                if (left <= 0) {
                    onTimeout();
                    return;
                }
                setTimeout(attempt, wait);
            });
        }
        attempt();
    };

    ER.compressImage = function (file, onDone) {
        if (!file || !/^image\//.test(String(file.type || ''))) {
            onDone('Please choose an image file.');
            return;
        }
        var reader = new FileReader();
        reader.onload = function () {
            var image = new Image();
            image.onload = function () {
                try {
                    var maxSide = 1600;
                    var scale = Math.min(1, maxSide / Math.max(image.width, image.height));
                    var width = Math.max(1, Math.round(image.width * scale));
                    var height = Math.max(1, Math.round(image.height * scale));
                    var canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    var context = canvas.getContext('2d');
                    context.fillStyle = '#ffffff';
                    context.fillRect(0, 0, width, height);
                    context.drawImage(image, 0, 0, width, height);
                    var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                    onDone(null, dataUrl, width, height);
                } catch (err) {
                    onDone('Could not prepare this photo. Please try again.');
                }
            };
            image.onerror = function () {
                onDone('Could not read this photo. Please take another one.');
            };
            image.src = reader.result;
        };
        reader.onerror = function () {
            onDone('Could not read this photo. Please try again.');
        };
        reader.readAsDataURL(file);
    };

    ER.dataUrlParts = function (dataUrl) {
        var text = String(dataUrl || '');
        var comma = text.indexOf(',');
        var meta = comma >= 0 ? text.slice(5, comma) : '';
        var type = meta.split(';')[0] || 'image/jpeg';
        if (type.indexOf('image/') !== 0) type = 'image/jpeg';
        return {
            data: comma >= 0 ? text.slice(comma + 1) : '',
            type: type
        };
    };

    ER.driveFileId = function (url) {
        var text = String(url || '');
        var match = /\/d\/([^/?#]+)/.exec(text) || /[?&]id=([^&]+)/.exec(text);
        return match ? decodeURIComponent(match[1]) : '';
    };

    ER.driveThumb = function (url, width) {
        var id = ER.driveFileId(url);
        if (!id) return '';
        return 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) + '=w' + (width || 400);
    };

    ER.copyText = function (text, onDone) {
        function fallback() {
            var temp = document.createElement('textarea');
            temp.value = text;
            temp.style.position = 'fixed';
            temp.style.left = '-9999px';
            document.body.appendChild(temp);
            temp.select();
            var copied = false;
            try { copied = document.execCommand('copy'); } catch (err) { copied = false; }
            temp.remove();
            if (onDone) onDone(copied);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                if (onDone) onDone(true);
            }).catch(fallback);
        } else {
            fallback();
        }
    };
}());
