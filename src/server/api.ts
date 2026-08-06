import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

import { prisma } from "@/server/config/prisma";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { runDailyRoiAccrual } from "@/server/jobs/roiCron";

import * as AuthController from "@/server/modules/auth/auth.controller";
import * as PlansController from "@/server/modules/plans/plans.controller";
import * as InvestmentsController from "@/server/modules/investments/investments.controller";
import * as ReferralsController from "@/server/modules/referrals/referrals.controller";
import * as WalletController from "@/server/modules/wallet/wallet.controller";
import * as WithdrawalController from "@/server/modules/withdrawal/withdrawal.controller";
import * as AdminController from "@/server/modules/admin/admin.controller";
import * as TurnstileController from "@/server/modules/security/turnstile.controller";

void supabaseAdmin;

type AuthUser = {
    id: string;
    role: "USER" | "ADMIN";
};

type HandlerContext = {
    params: Record<string, string>;
    query: URLSearchParams;
    auth: AuthUser | null;
    token: string | null;
};

type Route = {
    method: string;
    pattern: string;
    auth?: "auth" | "admin";
    handler: (req: NextRequest, ctx: HandlerContext) => Promise<NextResponse>;
};

function json(data: any, status = 200) {
    return NextResponse.json(data, { status });
}

function getToken(req: NextRequest): string | null {
    const header = req.headers.get("authorization");

    if (header?.startsWith("Bearer ")) {
        return header.slice(7);
    }

    const cookieToken = req.cookies.get("apex_token")?.value;

    return cookieToken || null;
}

async function getAuth(req: NextRequest): Promise<{
    user: AuthUser | null;
    token: string | null;
}> {
    const token = getToken(req);

    if (!token) {
        return { user: null, token: null };
    }

    try {
        const payload: any = jwt.verify(token, process.env.JWT_SECRET || "");

        const session = await prisma.session.findUnique({
            where: { jwtId: payload.jti },
        });

        if (!session || session.expiresAt < new Date()) {
            return { user: null, token };
        }

        return {
            user: {
                id: payload.userId,
                role: payload.role as "USER" | "ADMIN",
            },
            token,
        };
    } catch {
        return { user: null, token };
    }
}

async function safeBody(req: NextRequest): Promise<any> {
    if (["GET", "HEAD"].includes(req.method.toUpperCase())) {
        return {};
    }

    try {
        return await req.json();
    } catch {
        return {};
    }
}

function mockRes() {
    let statusCode = 200;
    let responseBody: any = null;

    const res: any = {
        status(code: number) {
            statusCode = code;
            return res;
        },
        json(payload: any) {
            responseBody = payload;
            return res;
        },
        send(payload: any) {
            responseBody = payload;
            return res;
        },
        end(payload?: any) {
            if (payload !== undefined) {
                responseBody = payload;
            }
            return res;
        },
        setHeader() {
            return res;
        },
        getHeader() {
            return undefined;
        },
        cookie() {
            return res;
        },
    };

    return {
        res,
        getResponse: () => ({
            statusCode,
            body: responseBody,
        }),
    };
}

async function runExpress(
    handler: any,
    req: NextRequest,
    ctx: HandlerContext
): Promise<NextResponse> {
    const { res, getResponse } = mockRes();

    const expressReq: any = {
        headers: {
            authorization: ctx.token ? `Bearer ${ctx.token}` : undefined,
        },
        query: Object.fromEntries(ctx.query.entries()),
        params: ctx.params,
        body: await safeBody(req),
        user: ctx.auth,
        cookies: {},
        method: req.method,
    };

    await handler(expressReq, res);

    const result = getResponse();

    return NextResponse.json(result.body ?? {}, {
        status: result.statusCode,
    });
}

function call(handler: any) {
    return async (req: NextRequest, ctx: HandlerContext) => {
        return runExpress(handler, req, ctx);
    };
}

function matchPath(pattern: string, path: string) {
    const patternParts = pattern.split("/").filter(Boolean);
    const pathParts = path.split("/").filter(Boolean);

    if (patternParts.length !== pathParts.length) {
        return null;
    }

    const params: Record<string, string> = {};

    for (let i = 0; i < patternParts.length; i++) {
        const patternPart = patternParts[i];
        const pathPart = pathParts[i];

        if (patternPart.startsWith(":")) {
            params[patternPart.slice(1)] = decodeURIComponent(pathPart);
        } else if (patternPart !== pathPart) {
            return null;
        }
    }

    return params;
}

/* -----------------------------
 Inline serverless handlers
------------------------------ */

async function dashboardSummary(req: any, res: any) {
    const userId = req.user.id;
    const now = new Date();
    const from = new Date();
    from.setDate(now.getDate() - 13);

    const [
        user,
        activeInvestmentsAgg,
        pendingWithdrawalsAgg,
        depositsAgg,
        withdrawalsAgg,
        investmentReturnsAgg,
        referralTxAgg,
        referralEarningAgg,
        recentTransactions,
    ] = await Promise.all([
        prisma.user.findUnique({
            where: { id: userId },
            select: { balanceCents: true },
        }),
        prisma.investment.aggregate({
            where: { userId, status: "ACTIVE" },
            _sum: { amountCents: true },
            _count: { id: true },
        }),
        prisma.withdrawal.aggregate({
            where: { userId, status: "PENDING" },
            _sum: { amountCents: true },
            _count: { id: true },
        }),
        prisma.transaction.aggregate({
            where: { userId, type: "DEPOSIT", status: "COMPLETED" },
            _sum: { amountCents: true },
        }),
        prisma.withdrawal.aggregate({
            where: { userId, status: "APPROVED" },
            _sum: { amountCents: true },
        }),
        prisma.transaction.aggregate({
            where: {
                userId,
                type: "INVESTMENT_RETURN",
                status: "COMPLETED",
            },
            _sum: { amountCents: true },
        }),
        prisma.transaction.aggregate({
            where: {
                userId,
                type: "REFERRAL_EARNING",
                status: "COMPLETED",
            },
            _sum: { amountCents: true },
        }),
        prisma.referralEarning.findMany({
            where: { earnerId: userId },
            select: {
                amountCents: true,
            },
        }),
        prisma.transaction.findMany({
            where: {
                userId,
                createdAt: { gte: from },
                status: "COMPLETED",
            },
            select: {
                createdAt: true,
                amountCents: true,
                type: true,
            },
            orderBy: { createdAt: "asc" },
        }),
    ]);

    const balanceCents = user?.balanceCents ?? 0;
    const activeInvestmentsCount = activeInvestmentsAgg._count.id || 0;
    const activeInvestmentsCents = activeInvestmentsAgg._sum.amountCents || 0;
    const pendingWithdrawalsCount = pendingWithdrawalsAgg._count.id || 0;
    const pendingWithdrawalsCents = pendingWithdrawalsAgg._sum.amountCents || 0;
    const totalDepositsCents = depositsAgg._sum.amountCents || 0;
    const totalWithdrawalsCents = withdrawalsAgg._sum.amountCents || 0;
    const investmentReturnCents = investmentReturnsAgg._sum.amountCents || 0;
    const referralEarningFromTxCents = referralTxAgg._sum.amountCents || 0;

    const referralCommissionCents =
        (referralEarningAgg || []).reduce(
            (sum: number, r: any) => sum + r.amountCents,
            0
        ) || referralEarningFromTxCents;

    const totalEarningsCents =
        investmentReturnCents + referralEarningFromTxCents;

    const activeDepositsCents = totalDepositsCents;

    const dayMap: Record<string, number> = {};

    for (const tx of recentTransactions) {
        const d = new Date(tx.createdAt);
        const key = d.toISOString().slice(0, 10);

        let sign = 1;

        if (tx.type === "WITHDRAWAL") {
            sign = -1;
        }

        const prev = dayMap[key] || 0;
        dayMap[key] = prev + sign * tx.amountCents;
    }

    const performance: { date: string; netChangeCents: number }[] = [];
    const cursor = new Date(from);

    while (cursor <= now) {
        const key = cursor.toISOString().slice(0, 10);

        performance.push({
            date: key,
            netChangeCents: dayMap[key] || 0,
        });

        cursor.setDate(cursor.getDate() + 1);
    }

    res.json({
        balanceCents,
        activeInvestmentsCount,
        activeInvestmentsCents,
        activeDepositsCents,
        pendingWithdrawalsCount,
        pendingWithdrawalsCents,
        totalDepositsCents,
        totalWithdrawalsCents,
        totalEarningsCents,
        referralCommissionCents,
        performance,
    });
}

async function dashboardOverview(req: any, res: any) {
    const userId = req.user.id;

    const [user, investments, withdrawals] = await Promise.all([
        prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                email: true,
                name: true,
                username: true,
                balanceCents: true,
                createdAt: true,
                emailVerifiedAt: true,
            },
        }),
        prisma.investment.findMany({
            where: { userId },
            include: { plan: true },
            orderBy: { startDate: "desc" },
        }),
        prisma.withdrawal.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        }),
    ]);

    if (!user) {
        return res.status(404).json({ error: "User not found" });
    }

    const activeInvestments = investments.filter(
        (inv) => inv.status === "ACTIVE"
    );

    const pendingWithdrawals = withdrawals.filter(
        (w) => w.status === "PENDING"
    );

    return res.json({
        user: {
            id: user.id,
            email: user.email,
            name: user.name,
            username: user.username,
            balance: user.balanceCents / 100,
            createdAt: user.createdAt,
            emailVerifiedAt: user.emailVerifiedAt,
        },
        kpis: {
            totalBalance: user.balanceCents / 100,
            activeInvestments: activeInvestments.length,
            pendingWithdrawals: pendingWithdrawals.length,
        },
        investments: investments.map((inv) => ({
            id: inv.id,
            planName: inv.plan.name,
            planSlug: inv.plan.slug,
            amount: inv.amountCents / 100,
            status: inv.status,
            startDate: inv.startDate,
            endDate: inv.endDate,
            accruedReturn: inv.accruedReturnCents / 100,
        })),
        withdrawals: withdrawals.map((w) => ({
            id: w.id,
            amount: w.amountCents / 100,
            status: w.status,
            createdAt: w.createdAt,
        })),
    });
}

async function notificationsList(req: any, res: any) {
    const userId = req.user.id;

    const takeRaw = Number(req.query.take ?? 20);
    const take = Number.isFinite(takeRaw)
        ? Math.min(Math.max(takeRaw, 1), 50)
        : 20;

    const cursor =
        typeof req.query.cursor === "string" ? req.query.cursor : null;

    const [items, unreadCount] = await Promise.all([
        prisma.notification.findMany({
            where: { userId },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take,
            ...(cursor
                ? {
                    cursor: { id: cursor },
                    skip: 1,
                }
                : {}),
            select: {
                id: true,
                title: true,
                message: true,
                data: true,
                isRead: true,
                createdAt: true,
                readAt: true,
                createdBy: {
                    select: {
                        id: true,
                        username: true,
                        name: true,
                        role: true,
                    },
                },
            },
        }),
        prisma.notification.count({
            where: { userId, isRead: false },
        }),
    ]);

    const nextCursor = items.length === take ? items[items.length - 1].id : null;

    return res.json({
        items,
        unreadCount,
        nextCursor,
    });
}

async function notificationsUnreadCount(req: any, res: any) {
    const userId = req.user.id;

    const unreadCount = await prisma.notification.count({
        where: { userId, isRead: false },
    });

    return res.json({ unreadCount });
}

async function notificationsReadOne(req: any, res: any) {
    const userId = req.user.id;
    const id = req.params.id;

    const notification = await prisma.notification.findUnique({
        where: { id },
        select: { id: true, userId: true, isRead: true },
    });

    if (!notification || notification.userId !== userId) {
        return res.status(404).json({ error: "Notification not found" });
    }

    if (notification.isRead) {
        return res.json({ message: "Already read" });
    }

    await prisma.notification.update({
        where: { id },
        data: { isRead: true, readAt: new Date() },
    });

    return res.json({ message: "Marked as read" });
}

async function notificationsReadAll(req: any, res: any) {
    const userId = req.user.id;

    await prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true, readAt: new Date() },
    });

    return res.json({ message: "All notifications marked as read" });
}

async function referralOverview(req: any, res: any) {
    const userId = req.user.id;

    const me = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            username: true,
            email: true,
            name: true,
            referralCode: true,
        },
    });

    if (!me) return res.status(404).json({ error: "User not found" });

    const referredUsers = await prisma.user.findMany({
        where: { referredById: userId },
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            username: true,
            email: true,
            name: true,
            createdAt: true,
        },
        take: 500,
    });

    const referredIds = referredUsers.map((u) => u.id);

    const depositStats =
        referredIds.length === 0
            ? []
            : await prisma.transaction.groupBy({
                by: ["userId"],
                where: {
                    userId: { in: referredIds },
                    type: "DEPOSIT",
                    status: "COMPLETED",
                },
                _sum: { amountCents: true },
                _count: { _all: true },
                _max: { createdAt: true },
            });

    const depositsByUserId = new Map<
        string,
        {
            totalDepositsCents: number;
            depositsCount: number;
            lastDepositAt: Date | null;
        }
    >();

    for (const row of depositStats as any[]) {
        depositsByUserId.set(row.userId as string, {
            totalDepositsCents: row._sum.amountCents ?? 0,
            depositsCount: row._count._all ?? 0,
            lastDepositAt: (row._max.createdAt as Date) ?? null,
        });
    }

    const referralCommissionAgg = await prisma.transaction.aggregate({
        where: {
            userId,
            type: "REFERRAL_EARNING",
            status: "COMPLETED",
        },
        _sum: { amountCents: true },
    });

    const referralCommissionCents = referralCommissionAgg._sum.amountCents ?? 0;

    const referred = referredUsers.map((u) => {
        const stats = depositsByUserId.get(u.id);

        return {
            id: u.id,
            username: u.username,
            email: u.email,
            name: u.name,
            joinedAt: u.createdAt,
            totalDepositsCents: stats?.totalDepositsCents ?? 0,
            depositsCount: stats?.depositsCount ?? 0,
            lastDepositAt: stats?.lastDepositAt ?? null,
        };
    });

    const totalReferredDepositsCents = referred.reduce(
        (sum, r) => sum + r.totalDepositsCents,
        0
    );

    return res.json({
        me: {
            referralCode: me.referralCode,
        },
        stats: {
            referredCount: referredUsers.length,
            referralCommissionCents,
            totalReferredDepositsCents,
        },
        referredUsers: referred,
    });
}

async function securitySessions(req: any, res: any) {
    const userId = req.user.id;

    const sessions = await prisma.session.findMany({
        where: {
            userId,
            expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
            id: true,
            jwtId: true,
            createdAt: true,
            expiresAt: true,
        },
    });

    return res.json({
        sessions: sessions.map((s) => ({
            id: s.id,
            jwtId: s.jwtId,
            createdAt: s.createdAt,
            expiresAt: s.expiresAt,
        })),
    });
}

async function securityLogoutAll(req: any, res: any) {
    const userId = req.user.id;

    await prisma.session.deleteMany({ where: { userId } });

    return res.json({ message: "All sessions have been logged out." });
}

async function securityChangePassword(req: any, res: any) {
    const userId = req.user.id;
    const { currentPassword, newPassword, logoutAll } = req.body as {
        currentPassword?: string;
        newPassword?: string;
        logoutAll?: boolean;
    };

    if (!currentPassword || !newPassword) {
        return res
            .status(400)
            .json({ error: "Current password and new password are required" });
    }

    if (typeof newPassword !== "string" || newPassword.length < 8) {
        return res
            .status(400)
            .json({ error: "New password must be at least 8 characters" });
    }

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { passwordHash: true },
    });

    if (!user) return res.status(404).json({ error: "User not found" });

    const ok = await bcrypt.compare(currentPassword, user.passwordHash);

    if (!ok) {
        return res.status(400).json({ error: "Current password is incorrect" });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await prisma.$transaction(async (tx) => {
        await tx.user.update({
            where: { id: userId },
            data: { passwordHash },
        });

        if (logoutAll) {
            await tx.session.deleteMany({ where: { userId } });
        }
    });

    return res.json({
        message: logoutAll
            ? "Password updated. All sessions have been logged out."
            : "Password updated successfully.",
    });
}

async function pricesPairs() {
    return json({
        pairs: ["BTC/USDT", "ETH/USDT", "GOLD", "NAS100"],
    });
}

async function cronRoi(req: NextRequest, ctx: HandlerContext) {
    const secret = process.env.CRON_SECRET || "";
    const authHeader = req.headers.get("authorization");
    const querySecret = ctx.query.get("secret");

    const isValid =
        secret &&
        (authHeader === `Bearer ${secret}` || querySecret === secret);

    if (!isValid) {
        return json({ error: "Unauthorized" }, 401);
    }

    await runDailyRoiAccrual();

    return json({
        ok: true,
        supabaseEnabled: Boolean(supabaseAdmin),
    });
}

/* -----------------------------
 Route table
------------------------------ */

const routes: Route[] = [
    // Auth
    { method: "POST", pattern: "auth/register", handler: call(AuthController.register) },
    { method: "POST", pattern: "auth/login", handler: call(AuthController.login) },
    { method: "GET", pattern: "auth/me", auth: "auth", handler: call(AuthController.me) },
    { method: "GET", pattern: "auth/verify-email", handler: call(AuthController.verifyEmail) },
    {
        method: "POST",
        pattern: "auth/resend-verification",
        auth: "auth",
        handler: call(AuthController.resendVerification),
    },
    { method: "PUT", pattern: "auth/profile", auth: "auth", handler: call(AuthController.updateProfile) },
    {
        method: "POST",
        pattern: "auth/change-password",
        auth: "auth",
        handler: call(AuthController.changePassword),
    },
    { method: "POST", pattern: "auth/forgot-password", handler: call(AuthController.forgotPassword) },
    { method: "POST", pattern: "auth/reset-password", handler: call(AuthController.resetPassword) },

    // Plans
    { method: "GET", pattern: "plans", auth: "auth", handler: call(PlansController.listPlans) },

    // Investments
    {
        method: "GET",
        pattern: "investments/my",
        auth: "auth",
        handler: call(InvestmentsController.getMyInvestments),
    },
    {
        method: "POST",
        pattern: "investments",
        auth: "auth",
        handler: call(InvestmentsController.createInvestment),
    },

    // Referrals
    {
        method: "GET",
        pattern: "referrals/summary",
        auth: "auth",
        handler: call(ReferralsController.myReferralSummary),
    },
    {
        method: "GET",
        pattern: "referrals/leaderboard",
        handler: call(ReferralsController.leaderboard),
    },
    {
        method: "PUT",
        pattern: "referrals/settings",
        auth: "admin",
        handler: call(ReferralsController.updateCommissionSettings),
    },
    {
        method: "GET",
        pattern: "referrals/overview",
        auth: "auth",
        handler: call(referralOverview),
    },

    // Wallet
    {
        method: "GET",
        pattern: "wallet/deposits/my",
        auth: "auth",
        handler: call(WalletController.listMyDeposits),
    },
    {
        method: "POST",
        pattern: "wallet/deposits",
        auth: "auth",
        handler: call(WalletController.createDepositRequest),
    },
    {
        method: "GET",
        pattern: "wallet/deposit-addresses",
        auth: "auth",
        handler: call(WalletController.getDepositAddresses),
    },
    {
        method: "GET",
        pattern: "wallet/me/wallet-addresses",
        auth: "auth",
        handler: call(WalletController.getMyWalletAddresses),
    },
    {
        method: "PUT",
        pattern: "wallet/me/wallet-addresses",
        auth: "auth",
        handler: call(WalletController.upsertMyWalletAddresses),
    },
    {
        method: "GET",
        pattern: "wallet/addresses",
        auth: "auth",
        handler: call(WalletController.getMyWalletAddresses),
    },
    {
        method: "PUT",
        pattern: "wallet/addresses",
        auth: "auth",
        handler: call(WalletController.upsertMyWalletAddresses),
    },
    {
        method: "GET",
        pattern: "wallet/transactions/my",
        auth: "auth",
        handler: call(WalletController.listMyTransactions),
    },

    // Withdrawals
    {
        method: "GET",
        pattern: "withdrawals/summary",
        auth: "auth",
        handler: call(WithdrawalController.getWithdrawSummary),
    },
    {
        method: "GET",
        pattern: "withdrawals/my",
        auth: "auth",
        handler: call(WithdrawalController.listMyWithdrawals),
    },
    {
        method: "POST",
        pattern: "withdrawals",
        auth: "auth",
        handler: call(WithdrawalController.createWithdrawalRequest),
    },

    // Admin deposits
    {
        method: "GET",
        pattern: "admin/deposits",
        auth: "admin",
        handler: call(AdminController.listDepositRequests),
    },
    {
        method: "POST",
        pattern: "admin/deposits/:id/approve",
        auth: "admin",
        handler: call(AdminController.approveDepositRequest),
    },
    {
        method: "POST",
        pattern: "admin/deposits/:id/reject",
        auth: "admin",
        handler: call(AdminController.rejectDepositRequest),
    },

    // Admin settings
    {
        method: "GET",
        pattern: "admin/settings",
        auth: "admin",
        handler: call(AdminController.getPlatformSettings),
    },
    {
        method: "PUT",
        pattern: "admin/settings",
        auth: "admin",
        handler: call(AdminController.updatePlatformSettings),
    },

    // Admin withdrawals
    {
        method: "GET",
        pattern: "admin/withdrawals",
        auth: "admin",
        handler: call(AdminController.listWithdrawalRequests),
    },
    {
        method: "POST",
        pattern: "admin/withdrawals/:id/approve",
        auth: "admin",
        handler: call(AdminController.approveWithdrawalRequest),
    },
    {
        method: "POST",
        pattern: "admin/withdrawals/:id/reject",
        auth: "admin",
        handler: call(AdminController.rejectWithdrawalRequest),
    },

    // Admin notifications
    {
        method: "POST",
        pattern: "admin/notifications/send",
        auth: "admin",
        handler: call(AdminController.sendUserNotification),
    },

    // Admin users
    {
        method: "GET",
        pattern: "admin/users",
        auth: "admin",
        handler: call(AdminController.adminListUsers),
    },
    {
        method: "PUT",
        pattern: "admin/users/:id",
        auth: "admin",
        handler: call(AdminController.adminUpdateUser),
    },
    {
        method: "DELETE",
        pattern: "admin/users/:id",
        auth: "admin",
        handler: call(AdminController.adminDeleteUser),
    },
    {
        method: "POST",
        pattern: "admin/users/:id/balance",
        auth: "admin",
        handler: call(AdminController.adminAdjustUserBalance),
    },

    // Dashboard
    {
        method: "GET",
        pattern: "dashboard/summary",
        auth: "auth",
        handler: call(dashboardSummary),
    },
    {
        method: "GET",
        pattern: "dashboard/overview",
        auth: "auth",
        handler: call(dashboardOverview),
    },

    // Security
    {
        method: "GET",
        pattern: "security/sessions",
        auth: "auth",
        handler: call(securitySessions),
    },
    {
        method: "POST",
        pattern: "security/logout-all",
        auth: "auth",
        handler: call(securityLogoutAll),
    },
    {
        method: "POST",
        pattern: "security/change-password",
        auth: "auth",
        handler: call(securityChangePassword),
    },
    {
        method: "POST",
        pattern: "security/verify-human",
        handler: call(TurnstileController.verifyHuman),
    },

    // Notifications
    {
        method: "GET",
        pattern: "notifications",
        auth: "auth",
        handler: call(notificationsList),
    },
    {
        method: "GET",
        pattern: "notifications/unread-count",
        auth: "auth",
        handler: call(notificationsUnreadCount),
    },
    {
        method: "POST",
        pattern: "notifications/read-all",
        auth: "auth",
        handler: call(notificationsReadAll),
    },
    {
        method: "POST",
        pattern: "notifications/:id/read",
        auth: "auth",
        handler: call(notificationsReadOne),
    },

    // Prices
    {
        method: "GET",
        pattern: "prices/pairs",
        handler: pricesPairs,
    },

    // Cron
    {
        method: "GET",
        pattern: "cron/roi",
        handler: cronRoi,
    },
    {
        method: "POST",
        pattern: "cron/roi",
        handler: cronRoi,
    },
];

export async function handleApi(
    method: string,
    req: NextRequest,
    context: any
) {
    try {
        const resolvedParams = context?.params ? await context.params : {};

        const apiSegments: string[] = Array.isArray(resolvedParams?.api)
            ? resolvedParams.api
            : resolvedParams?.api
                ? [resolvedParams.api]
                : [];

        const path = apiSegments.filter(Boolean).join("/");

        const { user, token } = await getAuth(req);

        for (const route of routes) {
            if (route.method !== method) continue;

            const params = matchPath(route.pattern, path);

            if (!params) continue;

            const ctx: HandlerContext = {
                params,
                query: req.nextUrl.searchParams,
                auth: user,
                token,
            };

            if (route.auth === "auth" && !user) {
                return json({ error: "Unauthorized" }, 401);
            }

            if (route.auth === "admin" && (!user || user.role !== "ADMIN")) {
                return json({ error: "Forbidden" }, 403);
            }

            return await route.handler(req, ctx);
        }

        return json({ error: "Not found" }, 404);
    } catch (error: any) {
        console.error("[API ERROR]", error);

        return json({ error: error?.message || "Internal server error" }, 500);
    }
}