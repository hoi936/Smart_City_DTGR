const jsdom = require("jsdom");
const { JSDOM } = jsdom;
const fs = require("fs");

const html = fs.readFileSync("/home/user/v16-smart-city/apps/ha_tang_do_thi/ha_tang_do_thi/www/map.html", "utf-8");

const dom = new JSDOM(html, { runScripts: "dangerously", resources: "usable" });

dom.window.onerror = function(msg) {
    console.log("JSDOM Error:", msg);
};

dom.window.addEventListener("load", () => {
    console.log("JSDOM Load Event Fired");
    console.log("loginForm listener?", dom.window.document.getElementById('login-form').onsubmit);
});
