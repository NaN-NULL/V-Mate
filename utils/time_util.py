def print_time_used(start_time: float, end_time: float, operation_name: str) -> None:
    print(f"{"="*10}【{operation_name}】Complete, Cost【{end_time - start_time:.6f}s】{"="*10}")
