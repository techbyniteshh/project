const { handleApi } = require("../local-server");

module.exports = async (req, res) => {
  try {
    return await handleApi(req, res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, message: err.message }));
  }
};
