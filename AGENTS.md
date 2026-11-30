# 사고보고 앱 작업 지침

- 앱 화면에서 입력 항목을 추가하거나 수정할 때 같은 구역의 인접 항목이 사용하는 글꼴, 크기, 굵기, 색상과 간격을 유지한다.
- `src/App.css`의 공통 클래스 `form-group`, `form-label`, `form-input`, `form-select`, `form-textarea`를 재사용한다. 라벨 텍스트에는 `form-label`을 직접 적용하고, `htmlFor`와 컨트롤의 `id`를 연결한다.
- 화면을 확인할 때 같은 줄에 배치된 라벨끼리, 입력란끼리 글꼴과 크기가 일치하는지 비교한다.
