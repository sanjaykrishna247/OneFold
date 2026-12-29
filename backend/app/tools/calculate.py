"""calculate(expression): safe arithmetic (no eval). + - * / // % ** and brackets, round/min/max/abs/sqrt."""
import ast
import math
import operator

from pydantic import BaseModel, Field

from .base import Out, Tool, ToolContext, ToolError

OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
       ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow}
UNARY = {ast.UAdd: operator.pos, ast.USub: operator.neg}
FUNCS = {"round": round, "min": min, "max": max, "abs": abs, "sqrt": math.sqrt}


class Args(BaseModel):
    expression: str = Field(min_length=1, max_length=200, description="Arithmetic only, such as 90 / (1 - 0.40).")


def evaluate(expression: str) -> float:
    """Walks the syntax tree and allows numbers, the operators above and the listed functions. Anything else is refused."""
    text = expression.replace("₹", "").replace(",", "").replace("×", "*").replace("÷", "/").strip()
    try:
        tree = ast.parse(text, mode="eval")
    except SyntaxError as exc:
        raise ToolError("That is not an arithmetic expression.") from exc

    def walk(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return walk(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in OPS:
            left, right = walk(node.left), walk(node.right)
            if isinstance(node.op, ast.Pow) and (abs(right) > 100 or abs(left) > 1e6):
                raise ToolError("That power is too large.")
            try:
                return OPS[type(node.op)](left, right)
            except ZeroDivisionError as exc:
                raise ToolError("Division by zero.") from exc
        if isinstance(node, ast.UnaryOp) and type(node.op) in UNARY:
            return UNARY[type(node.op)](walk(node.operand))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FUNCS and not node.keywords:
            return FUNCS[node.func.id](*[walk(a) for a in node.args])
        raise ToolError("Only numbers, + - * / // % ** and round/min/max/abs/sqrt are allowed.")

    value = walk(tree)
    if isinstance(value, float) and (math.isinf(value) or math.isnan(value)):
        raise ToolError("The result is not a finite number.")
    return value


def show(value: float) -> str:
    return f"{value:,.4f}".rstrip("0").rstrip(".") if isinstance(value, float) else f"{value:,}"


async def run(tc: ToolContext, a: Args) -> Out:
    value = evaluate(a.expression)
    return Out(f"{a.expression.strip()} = {show(value)}", f"calculated: {a.expression.strip()} = {show(value)}")


TOOL = Tool("calculate", "Exact arithmetic for prices, margins and money. Returns the number and the working.", Args, run, "calculated")
