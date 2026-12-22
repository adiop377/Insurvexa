const { Product } = require('../models');
const { codeFromPrefix } = require('../utils/helpers');
const { formatCurrency } = require('../utils/dates');
const AppError = require('../utils/AppError');

async function index(req, res) {
  const products = await Product.findAll({
    where: { organization_id: req.tenantId },
    order: [['name', 'ASC']],
  });
  const org = req.user.organization;
  return res.render('products/index', {
    title: 'Products & Services',
    products,
    formatCurrency: (v) => formatCurrency(v, org ? org.currency : 'INR', org ? org.currency_symbol : '₹'),
  });
}

async function store(req, res) {
  const product = await Product.create({
    organization_id: req.tenantId,
    code: req.body.code || codeFromPrefix('PRD', `${Date.now().toString(36).slice(-3).toUpperCase()}${Math.floor(10 + Math.random() * 90)}`),
    name: req.body.name,
    category: req.body.category || null,
    description: req.body.description || null,
    price: Number(req.body.price || 0),
    tax_rate: Number(req.body.tax_rate || 0),
    default_commission_rate: Number(req.body.default_commission_rate || 0),
    is_active: req.body.is_active !== false,
  });
  req.session.flash = { type: 'success', message: `Product "${product.name}" added.` };
  return res.redirect('/products');
}

async function update(req, res) {
  const product = await Product.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!product) throw AppError.notFound('Product not found.');
  await product.update(req.body);
  req.session.flash = { type: 'success', message: 'Product updated.' };
  return res.redirect('/products');
}

async function destroy(req, res) {
  const product = await Product.findOne({ where: { id: req.params.id, organization_id: req.tenantId } });
  if (!product) throw AppError.notFound('Product not found.');
  await product.destroy();
  req.session.flash = { type: 'success', message: 'Product deleted.' };
  return res.redirect('/products');
}

module.exports = { index, store, update, destroy };
