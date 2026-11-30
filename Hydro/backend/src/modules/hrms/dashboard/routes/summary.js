const express = require('express');
const router = express.Router();
const Leave = require('../../../../shared/models/Leave');
const Expense = require('../../../../shared/models/Expense');
const Attendance = require('../../../../shared/models/Attendance');
const Employee = require('../../../../shared/models/Employee');
const RegisteredAttendanceService = require('../../../../shared/services/RegisteredAttendanceService');

const { Op } = require('sequelize');

const getAuthoritativeISTDate = (d = new Date()) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(d));
  } catch {
    return new Date().toISOString().split('T')[0];
  }
};

const handleSummary = async (req, res) => {
  try {
    const todayStr = getAuthoritativeISTDate();
    let altDate = todayStr;
    if (todayStr.includes('-')) {
      const parts = todayStr.split('-');
      if (parts.length === 3) {
        altDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }

    const [pendingLeavesCount, pendingExpensesCount, todayAttendanceCount, activeEmployeesCount, regExceptions] = await Promise.all([
      Leave.count({ where: { status: 'pending' } }),
      Expense.count({ where: { status: 'pending' } }),
      Attendance.count({ 
        distinct: true,
        col: 'userId',
        where: { 
          date: { [Op.in]: [todayStr, altDate] }
        } 
      }),
      Employee.count({ 
        where: { 
          [Op.and]: [
            {
              [Op.or]: [
                { isSystemAccount: false },
                { isSystemAccount: null }
              ]
            },
            {
              [Op.or]: [
                { status: 'ACTIVE' },
                { status: null }
              ]
            }
          ]
        } 
      }),
      RegisteredAttendanceService.getMonthExceptions({ month: todayStr.slice(0, 7) }).catch(() => ({ count: 0 }))
    ]);

    return res.status(200).json({
      pendingLeavesCount,
      pendingExpensesCount,
      todayAttendanceCount,
      activeEmployeesCount,
      regularizationCount: regExceptions?.count || 0,
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error fetching dashboard summary:', error);
    return res.status(500).json({ error: error.message });
  }
};

router.get('/', handleSummary);
router.get('/summary', handleSummary);

module.exports = router;
