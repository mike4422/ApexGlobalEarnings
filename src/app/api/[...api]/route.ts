import { NextRequest } from "next/server";
import { handleApi } from "@/server/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, context: any) {
    return handleApi("GET", req, context);
}

export async function POST(req: NextRequest, context: any) {
    return handleApi("POST", req, context);
}

export async function PUT(req: NextRequest, context: any) {
    return handleApi("PUT", req, context);
}

export async function PATCH(req: NextRequest, context: any) {
    return handleApi("PATCH", req, context);
}

export async function DELETE(req: NextRequest, context: any) {
    return handleApi("DELETE", req, context);
}

export async function HEAD(req: NextRequest, context: any) {
    return handleApi("HEAD", req, context);
}

export async function OPTIONS(req: NextRequest, context: any) {
    return handleApi("OPTIONS", req, context);
}